import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Project } from '../../src/models/Project.js';
import { signToken } from '../../src/services/authService.js';
import { eventBus, EVENTS } from '../../src/utils/events.js';
import { now } from '../../src/utils/time.js';

describe('Integration: Projects, Scope Clarity Card and State Machine', () => {
  let mongoServer;
  let app;

  let verifiedRequester;
  let verifiedRequesterToken;
  let verifiedOrg;

  let pendingRequester;
  let pendingRequesterToken;

  let secondRequester;
  let secondRequesterToken;

  let studentUser;
  let studentToken;

  let moderatorUser;
  let moderatorToken;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await mongoose.connect(uri);

    app = createApp();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await Project.deleteMany({});
    await Organisation.deleteMany({});
    await User.deleteMany({});

    // 1. Verified Requester & Organisation
    verifiedRequester = await User.create({
      name: 'Requester Alpha',
      email: 'alpha@campus.edu',
      passwordHash: 'dummyhash',
      role: 'requester',
    });
    verifiedRequesterToken = signToken(verifiedRequester);

    verifiedOrg = await Organisation.create({
      ownerId: verifiedRequester._id,
      name: 'Alpha Robotics Lab',
      type: 'department',
      contactEmail: 'robotics@campus.edu',
      status: 'verified',
    });

    // 2. Pending Requester & Organisation
    pendingRequester = await User.create({
      name: 'Requester Beta',
      email: 'beta@campus.edu',
      passwordHash: 'dummyhash',
      role: 'requester',
    });
    pendingRequesterToken = signToken(pendingRequester);

    await Organisation.create({
      ownerId: pendingRequester._id,
      name: 'Beta Pending Club',
      type: 'club',
      contactEmail: 'pending@campus.edu',
      status: 'pending',
    });

    // 3. Second Verified Requester (different organisation)
    secondRequester = await User.create({
      name: 'Requester Gamma',
      email: 'gamma@campus.edu',
      passwordHash: 'dummyhash',
      role: 'requester',
    });
    secondRequesterToken = signToken(secondRequester);

    await Organisation.create({
      ownerId: secondRequester._id,
      name: 'Gamma Green Initiative',
      type: 'ngo',
      contactEmail: 'green@campus.edu',
      status: 'verified',
    });

    // 4. Student
    studentUser = await User.create({
      name: 'Student One',
      email: 'student@campus.edu',
      passwordHash: 'dummyhash',
      role: 'student',
    });
    studentToken = signToken(studentUser);

    // 5. Moderator
    moderatorUser = await User.create({
      name: 'Moderator One',
      email: 'mod@campus.edu',
      passwordHash: 'dummyhash',
      role: 'moderator',
    });
    moderatorToken = signToken(moderatorUser);
  });

  describe('1. Create Project (POST /api/projects)', () => {
    test('with verified requester, POST /api/projects with only a title: 201, status Draft', async () => {
      const res = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({
          title: 'Campus Energy Audit Prototype',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('Draft');
      expect(res.body.data.scopeCard.title).toBe('Campus Energy Audit Prototype');
      expect(res.body.data.orgId.toString()).toBe(verifiedOrg._id.toString());
      expect(res.body.data.createdBy.toString()).toBe(verifiedRequester._id.toString());
    });

    test('a requester whose organisation is still pending: 403 ORG_NOT_VERIFIED', async () => {
      const res = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${pendingRequesterToken}`)
        .send({
          title: 'Pending Org Task',
        });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('ORG_NOT_VERIFIED');
    });

    test('a student cannot create projects: 403 FORBIDDEN', async () => {
      const res = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          title: 'Student Attempt Task',
        });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    test('send "status":"Closed" in create body: status does not change and remains Draft', async () => {
      const res = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({
          title: 'Status Injection Attempt',
          status: 'Closed',
        });

      expect(res.status).toBe(201);
      expect(res.body.data.status).toBe('Draft');
    });

    test('compensation paid without amount fails validation: 400 VALIDATION_ERROR', async () => {
      const res = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({
          title: 'Paid Task Missing Amount',
          compensation: 'paid',
        });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details.some((d) => d.field === 'amountInr')).toBe(true);
    });

    test('compensation paid with valid positive amount succeeds: 201 Created', async () => {
      const res = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({
          title: 'Paid Task With Amount',
          compensation: 'paid',
          amountInr: 2500,
        });

      expect(res.status).toBe(201);
      expect(res.body.data.scopeCard.compensation).toBe('paid');
      expect(res.body.data.scopeCard.amountInr).toBe(2500);
    });
  });

  describe('2. Publish Project (POST /api/projects/:id/publish)', () => {
    test('POST /api/projects/:id/publish on incomplete draft: 400 naming missing fields', async () => {
      // Create draft with only a title
      const createRes = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({ title: 'Bare Minimum Draft' });

      const projectId = createRes.body.data.id;

      const pubRes = await request(app)
        .post(`/api/projects/${projectId}/publish`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`);

      expect(pubRes.status).toBe(400);
      expect(pubRes.body.error.code).toBe('VALIDATION_ERROR');

      const missingFields = pubRes.body.error.details.map((d) => d.field);
      expect(missingFields).toEqual(
        expect.arrayContaining(['summary', 'deliverable', 'acceptanceCriteria', 'skills', 'effortHours', 'dueDate'])
      );
    });

    test('due date less than 2 days in the future is rejected with 400 VALIDATION_ERROR', async () => {
      const tomorrow = new Date(now().getTime() + 24 * 60 * 60 * 1000);

      const createRes = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({
          title: 'Near Due Date Task',
          summary: 'A project summary that is sufficiently detailed.',
          deliverable: 'A detailed design document deliverable.',
          acceptanceCriteria: ['Must pass benchmark test', 'Must submit source files'],
          skills: [{ name: 'react', level: 3, weight: 2 }],
          effortHours: 15,
          dueDate: tomorrow.toISOString(),
          compensation: 'volunteer',
        });

      const projectId = createRes.body.data.id;

      const pubRes = await request(app)
        .post(`/api/projects/${projectId}/publish`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`);

      expect(pubRes.status).toBe(400);
      expect(pubRes.body.error.code).toBe('VALIDATION_ERROR');
      expect(pubRes.body.error.details.some((d) => d.field === 'dueDate')).toBe(true);
    });

    test('fill in a full card and publish: transitions to Published, sets timestamps, emits project.published', async () => {
      const futureDueDate = new Date(now().getTime() + 5 * 24 * 60 * 60 * 1000);

      // Create draft with partial card
      const createRes = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({ title: 'Full Scope Clarity Card Project' });

      const projectId = createRes.body.data.id;

      // Update with full card fields
      await request(app)
        .put(`/api/projects/${projectId}`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({
          summary: 'Build responsive web dashboard for campus energy monitoring system.',
          deliverable: 'GitHub repository with clean code, test coverage, and documentation.',
          acceptanceCriteria: [
            'Responsive layout across mobile and desktop devices',
            'Integrated real-time charts with mocked energy telemetry',
            'Jest unit tests with at least 80% code coverage',
          ],
          skills: [
            { name: 'react', level: 3, weight: 3 },
            { name: 'typescript', level: 2, weight: 2 },
          ],
          effortHours: 25,
          dueDate: futureDueDate.toISOString(),
          compensation: 'paid',
          amountInr: 3000,
          revisionLimit: 2,
          sdgTags: [7, 11, 13],
          isGreen: true,
          supervisorNote: 'Lab supervisor will conduct weekly check-ins.',
        });

      let publishedEventPayload = null;
      const listener = (payload) => {
        publishedEventPayload = payload;
      };
      eventBus.on(EVENTS.PROJECT_PUBLISHED, listener);

      const pubRes = await request(app)
        .post(`/api/projects/${projectId}/publish`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`);

      eventBus.off(EVENTS.PROJECT_PUBLISHED, listener);

      expect(pubRes.status).toBe(200);
      expect(pubRes.body.success).toBe(true);
      expect(pubRes.body.data.status).toBe('Published');
      expect(pubRes.body.data.publishedAt).toBeTruthy();
      expect(pubRes.body.data.visibleToAllAt).toBeTruthy();

      expect(publishedEventPayload).toMatchObject({
        projectId,
        orgId: verifiedOrg._id.toString(),
      });
    });

    test('another requester publishing your project: 403 FORBIDDEN', async () => {
      const createRes = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({ title: 'Requester Alpha Project' });

      const projectId = createRes.body.data.id;

      const pubRes = await request(app)
        .post(`/api/projects/${projectId}/publish`)
        .set('Authorization', `Bearer ${secondRequesterToken}`);

      expect(pubRes.status).toBe(403);
      expect(pubRes.body.error.code).toBe('FORBIDDEN');
    });

    test('publishing an already Published project returns 409 ILLEGAL_TRANSITION', async () => {
      const futureDueDate = new Date(now().getTime() + 5 * 24 * 60 * 60 * 1000);

      const createRes = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({
          title: 'Publish Twice Project',
          summary: 'Valid summary meeting length requirement.',
          deliverable: 'Working web component with full test suite.',
          acceptanceCriteria: ['Valid criterion one', 'Valid criterion two'],
          skills: [{ name: 'python', level: 4, weight: 2 }],
          effortHours: 10,
          dueDate: futureDueDate.toISOString(),
          compensation: 'volunteer',
        });

      const projectId = createRes.body.data.id;

      // First publish succeeds
      const firstPub = await request(app)
        .post(`/api/projects/${projectId}/publish`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`);
      expect(firstPub.status).toBe(200);

      // Second publish fails with 409 ILLEGAL_TRANSITION
      const secondPub = await request(app)
        .post(`/api/projects/${projectId}/publish`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`);

      expect(secondPub.status).toBe(409);
      expect(secondPub.body.error.code).toBe('ILLEGAL_TRANSITION');
    });
  });

  describe('3. Update Project (PUT /api/projects/:id)', () => {
    test('send "status":"Closed" in edit body: status does not change', async () => {
      const createRes = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({ title: 'Draft Before Update' });

      const projectId = createRes.body.data.id;

      const editRes = await request(app)
        .put(`/api/projects/${projectId}`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({
          title: 'Draft After Update',
          status: 'Closed',
        });

      expect(editRes.status).toBe(200);
      expect(editRes.body.data.status).toBe('Draft');
      expect(editRes.body.data.scopeCard.title).toBe('Draft After Update');
    });

    test('another requester editing your project: 403 FORBIDDEN', async () => {
      const createRes = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({ title: 'Org Alpha Project' });

      const projectId = createRes.body.data.id;

      const editRes = await request(app)
        .put(`/api/projects/${projectId}`)
        .set('Authorization', `Bearer ${secondRequesterToken}`)
        .send({ title: 'Hacked Title' });

      expect(editRes.status).toBe(403);
      expect(editRes.body.error.code).toBe('FORBIDDEN');
    });

    test('after publishing, a full edit is refused (400 FIELD_RESTRICTION); editing only summary works', async () => {
      const futureDueDate = new Date(now().getTime() + 4 * 24 * 60 * 60 * 1000);

      const createRes = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({
          title: 'Published Project For Edit Test',
          summary: 'Original summary before publish.',
          deliverable: 'Original deliverable description.',
          acceptanceCriteria: ['Original criterion 1', 'Original criterion 2'],
          skills: [{ name: 'javascript', level: 3, weight: 2 }],
          effortHours: 20,
          dueDate: futureDueDate.toISOString(),
          compensation: 'volunteer',
        });

      const projectId = createRes.body.data.id;

      await request(app)
        .post(`/api/projects/${projectId}/publish`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`);

      // Attempting to edit title or skills after publish is refused
      const fullEditRes = await request(app)
        .put(`/api/projects/${projectId}`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({
          title: 'Changed Title After Publish',
          summary: 'Updated summary.',
        });

      expect(fullEditRes.status).toBe(400);
      expect(fullEditRes.body.error.code).toBe('FIELD_RESTRICTION');

      // Editing only summary works
      const summaryEditRes = await request(app)
        .put(`/api/projects/${projectId}`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({
          summary: 'Updated allowed summary for published project.',
        });

      expect(summaryEditRes.status).toBe(200);
      expect(summaryEditRes.body.data.scopeCard.summary).toBe(
        'Updated allowed summary for published project.'
      );
      expect(summaryEditRes.body.data.scopeCard.title).toBe('Published Project For Edit Test');

      // Editing published project with fewer than 2 acceptance criteria is rejected with 400
      const invalidCriteriaRes = await request(app)
        .put(`/api/projects/${projectId}`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({
          acceptanceCriteria: ['Single criterion only'],
        });

      expect(invalidCriteriaRes.status).toBe(400);
      expect(invalidCriteriaRes.body.error.code).toBe('VALIDATION_ERROR');

      // Editing published project with valid criteria (2 to 5) succeeds
      const validCriteriaRes = await request(app)
        .put(`/api/projects/${projectId}`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({
          acceptanceCriteria: ['New Criterion 1', 'New Criterion 2'],
        });

      expect(validCriteriaRes.status).toBe(200);
      expect(validCriteriaRes.body.data.scopeCard.acceptanceCriteria).toHaveLength(2);
    });
  });

  describe('4. Delete Project (DELETE /api/projects/:id)', () => {
    test('deleting a Draft works: 200 OK and removed from database', async () => {
      const createRes = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({ title: 'Draft To Delete' });

      const projectId = createRes.body.data.id;

      const delRes = await request(app)
        .delete(`/api/projects/${projectId}`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`);

      expect(delRes.status).toBe(200);
      expect(delRes.body.success).toBe(true);

      const inDb = await Project.findById(projectId);
      expect(inDb).toBeNull();
    });

    test('deleting a Published project is refused: 400 CANNOT_DELETE_NON_DRAFT', async () => {
      const futureDueDate = new Date(now().getTime() + 4 * 24 * 60 * 60 * 1000);

      const createRes = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({
          title: 'Published Project Cannot Delete',
          summary: 'Valid summary.',
          deliverable: 'Valid deliverable.',
          acceptanceCriteria: ['Crit 1', 'Crit 2'],
          skills: [{ name: 'figma', level: 2, weight: 1 }],
          effortHours: 12,
          dueDate: futureDueDate.toISOString(),
          compensation: 'volunteer',
        });

      const projectId = createRes.body.data.id;

      await request(app)
        .post(`/api/projects/${projectId}/publish`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`);

      const delRes = await request(app)
        .delete(`/api/projects/${projectId}`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`);

      expect(delRes.status).toBe(400);
      expect(delRes.body.error.code).toBe('CANNOT_DELETE_NON_DRAFT');
    });

    test('another requester deleting your project: 403 FORBIDDEN', async () => {
      const createRes = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({ title: 'Protected Draft' });

      const projectId = createRes.body.data.id;

      const delRes = await request(app)
        .delete(`/api/projects/${projectId}`)
        .set('Authorization', `Bearer ${secondRequesterToken}`);

      expect(delRes.status).toBe(403);
      expect(delRes.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('5. Get Project (GET /api/projects/:id)', () => {
    test('a student viewing your Draft: 403 FORBIDDEN', async () => {
      const createRes = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({ title: 'Secret Draft Project' });

      const projectId = createRes.body.data.id;

      const res = await request(app)
        .get(`/api/projects/${projectId}`)
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    test('another requester viewing your Draft: 403 FORBIDDEN', async () => {
      const createRes = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({ title: 'Alpha Draft Only' });

      const projectId = createRes.body.data.id;

      const res = await request(app)
        .get(`/api/projects/${projectId}`)
        .set('Authorization', `Bearer ${secondRequesterToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    test('owner viewing their own Draft: 200 OK', async () => {
      const createRes = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({ title: 'My Visible Draft' });

      const projectId = createRes.body.data.id;

      const res = await request(app)
        .get(`/api/projects/${projectId}`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.scopeCard.title).toBe('My Visible Draft');
    });

    test('moderator viewing a Draft: 200 OK', async () => {
      const createRes = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({ title: 'Draft For Mod Review' });

      const projectId = createRes.body.data.id;

      const res = await request(app)
        .get(`/api/projects/${projectId}`)
        .set('Authorization', `Bearer ${moderatorToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.scopeCard.title).toBe('Draft For Mod Review');
    });

    test('a student viewing the published project: 200 OK', async () => {
      const futureDueDate = new Date(now().getTime() + 4 * 24 * 60 * 60 * 1000);

      const createRes = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({
          title: 'Public Web Project',
          summary: 'Accessible to all students on campus.',
          deliverable: 'Web app with live deployment.',
          acceptanceCriteria: ['Passes accessibility checklist', 'Tested on Chrome and Firefox'],
          skills: [{ name: 'html-css', level: 2, weight: 1 }],
          effortHours: 8,
          dueDate: futureDueDate.toISOString(),
          compensation: 'volunteer',
        });

      const projectId = createRes.body.data.id;

      await request(app)
        .post(`/api/projects/${projectId}/publish`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({ isUrgent: true });

      const res = await request(app)
        .get(`/api/projects/${projectId}`)
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('Published');
      expect(res.body.data.scopeCard.title).toBe('Public Web Project');
    });

    test('removed project returns 404 for student/requester, 200 for moderator', async () => {
      const createRes = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({ title: 'Project To Remove' });

      const projectId = createRes.body.data.id;
      await Project.updateOne({ _id: projectId }, { removed: true, status: 'Published' });

      const studentRes = await request(app)
        .get(`/api/projects/${projectId}`)
        .set('Authorization', `Bearer ${studentToken}`);
      expect(studentRes.status).toBe(404);

      const modRes = await request(app)
        .get(`/api/projects/${projectId}`)
        .set('Authorization', `Bearer ${moderatorToken}`);
      expect(modRes.status).toBe(200);
      expect(modRes.body.data.removed).toBe(true);
    });
  });
});
