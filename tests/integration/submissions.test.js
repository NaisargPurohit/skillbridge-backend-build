import { jest } from '@jest/globals';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Project } from '../../src/models/Project.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { Application } from '../../src/models/Application.js';
import { Submission } from '../../src/models/Submission.js';
import { Notification } from '../../src/models/Notification.js';
import { signToken } from '../../src/services/authService.js';
import { registerListeners } from '../../src/services/listeners/index.js';
import { resetNotificationListeners } from '../../src/services/listeners/notificationListeners.js';
import { eventBus, EVENTS } from '../../src/utils/events.js';

describe('Integration: Work Submission, Revision Requests and Acceptance', () => {
  let mongoReplSet;
  let app;

  let requesterUser;
  let requesterToken;
  let requesterOrg;

  let otherRequester;
  let otherRequesterToken;

  let assignedStudent;
  let assignedStudentToken;

  let otherStudent;
  let otherStudentToken;

  let assignedProject;

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    const uri = mongoReplSet.getUri();
    await mongoose.connect(uri);

    await User.init();
    await Organisation.init();
    await Project.init();
    await StudentProfile.init();
    await Application.init();
    await Submission.init();
    await Notification.init();

    app = createApp();
    registerListeners();
  });

  afterAll(async () => {
    resetNotificationListeners();
    await mongoose.disconnect();
    await mongoReplSet.stop();
  });

  beforeEach(async () => {
    await User.deleteMany({});
    await Organisation.deleteMany({});
    await Project.deleteMany({});
    await StudentProfile.deleteMany({});
    await Application.deleteMany({});
    await Submission.deleteMany({});
    await Notification.deleteMany({});

    // 1. Create main requester and verified org
    requesterUser = await User.create({
      name: 'Project Requester',
      email: 'requester@skillbridge.edu',
      passwordHash: 'dummyhash123',
      role: 'requester',
    });
    requesterToken = signToken(requesterUser);

    requesterOrg = await Organisation.create({
      ownerId: requesterUser._id,
      name: 'Robotics Department',
      type: 'department',
      status: 'verified',
      contactEmail: 'robotics@skillbridge.edu',
    });

    // 2. Create another requester
    otherRequester = await User.create({
      name: 'Other Requester',
      email: 'other.req@skillbridge.edu',
      passwordHash: 'dummyhash123',
      role: 'requester',
    });
    otherRequesterToken = signToken(otherRequester);

    await Organisation.create({
      ownerId: otherRequester._id,
      name: 'Other Club',
      type: 'club',
      status: 'verified',
      contactEmail: 'other@skillbridge.edu',
    });

    // 3. Create assigned student with profile
    assignedStudent = await User.create({
      name: 'Alice Developer',
      email: 'alice@student.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
    });
    assignedStudentToken = signToken(assignedStudent);

    await StudentProfile.create({
      userId: assignedStudent._id,
      bio: 'Enthusiastic developer who builds web and IoT interfaces.',
      skills: [{ name: 'react', level: 4 }],
      weeklyHours: 15,
      tasksCompleted: 0,
      onTimeRate: 0,
      links: [{ label: 'GitHub', url: 'https://github.com/alice' }],
    });

    // 4. Create other student with profile
    otherStudent = await User.create({
      name: 'Bob Unassigned',
      email: 'bob@student.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
    });
    otherStudentToken = signToken(otherStudent);

    await StudentProfile.create({
      userId: otherStudent._id,
      bio: 'Passionate designer and developer with great enthusiasm.',
      skills: [{ name: 'figma', level: 3 }],
      weeklyHours: 10,
      tasksCompleted: 0,
      onTimeRate: 0,
      links: [{ label: 'Portfolio', url: 'https://bob.design' }],
    });

    // 5. Create an Assigned Project
    const futureDue = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
    assignedProject = await Project.create({
      orgId: requesterOrg._id,
      createdBy: requesterUser._id,
      status: 'Assigned',
      assignedTo: assignedStudent._id,
      assignedAt: new Date(),
      publishedAt: new Date(),
      visibleToAllAt: new Date(),
      scopeCard: {
        title: 'Autonomous Rover UI Dashboard',
        summary: 'Build telemetry frontend dashboard in React.',
        deliverable: 'Complete React repository with clean charts.',
        acceptanceCriteria: ['Valid telemetry charts', 'Websocket connection'],
        skills: [{ name: 'react', level: 3, weight: 1 }],
        effortHours: 20,
        dueDate: futureDue,
        compensation: 'paid',
        amountInr: 5000,
        revisionLimit: 2,
      },
    });
  });

  describe('1. Work Submission (POST /api/projects/:id/submit)', () => {
    test('Happy path: assigned student submits a link -> 201 Created, project Submitted, revisionNo 1', async () => {
      const eventSpy = jest.fn();
      eventBus.on(EVENTS.SUBMISSION_CREATED, eventSpy);

      const res = await request(app)
        .post(`/api/projects/${assignedProject._id}/submit`)
        .set('Authorization', `Bearer ${assignedStudentToken}`)
        .send({
          links: [{ label: 'GitHub Repo', url: 'https://github.com/alice/rover-ui' }],
          note: 'Completed all required telemetry charts with live mock websockets.',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('id');
      expect(res.body.data.projectId).toBe(assignedProject._id.toString());
      expect(res.body.data.studentId).toBe(assignedStudent._id.toString());
      expect(res.body.data.revisionNo).toBe(1);
      expect(res.body.data.status).toBe('submitted');
      expect(res.body.data.isLate).toBe(false);
      expect(res.body.data.links).toHaveLength(1);
      expect(res.body.data.links[0].label).toBe('GitHub Repo');
      expect(res.body.data.links[0].url).toBe('https://github.com/alice/rover-ui');

      // Verify project status in DB transitioned to 'Submitted'
      const updatedProj = await Project.findById(assignedProject._id);
      expect(updatedProj.status).toBe('Submitted');

      // Verify event emitted
      expect(eventSpy).toHaveBeenCalledTimes(1);
      expect(eventSpy.mock.calls[0][0].revisionNo).toBe(1);

      // Verify requester receives notification
      await new Promise((r) => setTimeout(r, 40));
      const notifs = await request(app)
        .get('/api/notifications')
        .set('Authorization', `Bearer ${requesterToken}`);
      expect(notifs.body.data.items).toHaveLength(1);
      expect(notifs.body.data.items[0].type).toBe('submission.created');
    });

    test('Any other student submitting returns 403 FORBIDDEN', async () => {
      const res = await request(app)
        .post(`/api/projects/${assignedProject._id}/submit`)
        .set('Authorization', `Bearer ${otherStudentToken}`)
        .send({
          links: [{ label: 'PR Link', url: 'https://github.com/bob/rover-ui' }],
        });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    test('Submitting again while the project is already Submitted returns 409 ILLEGAL_TRANSITION', async () => {
      // First submission
      await request(app)
        .post(`/api/projects/${assignedProject._id}/submit`)
        .set('Authorization', `Bearer ${assignedStudentToken}`)
        .send({
          links: [{ label: 'PR Link 1', url: 'https://github.com/alice/rover-ui/pull/1' }],
        });

      // Second submission without requester asking for revision
      const res = await request(app)
        .post(`/api/projects/${assignedProject._id}/submit`)
        .set('Authorization', `Bearer ${assignedStudentToken}`)
        .send({
          links: [{ label: 'PR Link 2', url: 'https://github.com/alice/rover-ui/pull/2' }],
        });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('ILLEGAL_TRANSITION');
    });

    test('Invalid link protocols (javascript:alert(1) or ftp://x) are refused with 400', async () => {
      const res1 = await request(app)
        .post(`/api/projects/${assignedProject._id}/submit`)
        .set('Authorization', `Bearer ${assignedStudentToken}`)
        .send({
          links: [{ label: 'Malicious Link', url: 'javascript:alert(1)' }],
        });
      expect(res1.status).toBe(400);

      const res2 = await request(app)
        .post(`/api/projects/${assignedProject._id}/submit`)
        .set('Authorization', `Bearer ${assignedStudentToken}`)
        .send({
          links: [{ label: 'FTP Link', url: 'ftp://files.com/code.zip' }],
        });
      expect(res2.status).toBe(400);
    });

    test('Submitting after dueDate marks submission as isLate: true', async () => {
      // Set dueDate in the past
      assignedProject.scopeCard.dueDate = new Date(Date.now() - 24 * 60 * 60 * 1000);
      await assignedProject.save();

      const res = await request(app)
        .post(`/api/projects/${assignedProject._id}/submit`)
        .set('Authorization', `Bearer ${assignedStudentToken}`)
        .send({
          links: [{ label: 'Late Repo', url: 'https://github.com/alice/rover-late' }],
        });

      expect(res.status).toBe(201);
      expect(res.body.data.isLate).toBe(true);
    });
  });

  describe('2. List Submissions (GET /api/projects/:id/submissions)', () => {
    let sub1;

    beforeEach(async () => {
      const res = await request(app)
        .post(`/api/projects/${assignedProject._id}/submit`)
        .set('Authorization', `Bearer ${assignedStudentToken}`)
        .send({
          links: [{ label: 'Initial Submission', url: 'https://github.com/alice/sub1' }],
          note: 'First draft',
        });
      sub1 = res.body.data;
    });

    test('Assigned student can list project submissions', async () => {
      const res = await request(app)
        .get(`/api/projects/${assignedProject._id}/submissions`)
        .set('Authorization', `Bearer ${assignedStudentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].id).toBe(sub1.id);
    });

    test('Owner requester can list project submissions', async () => {
      const res = await request(app)
        .get(`/api/projects/${assignedProject._id}/submissions`)
        .set('Authorization', `Bearer ${requesterToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].id).toBe(sub1.id);
    });

    test('Another student cannot list submissions (403 FORBIDDEN)', async () => {
      const res = await request(app)
        .get(`/api/projects/${assignedProject._id}/submissions`)
        .set('Authorization', `Bearer ${otherStudentToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    test('Another requester cannot list submissions (403 FORBIDDEN)', async () => {
      const res = await request(app)
        .get(`/api/projects/${assignedProject._id}/submissions`)
        .set('Authorization', `Bearer ${otherRequesterToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('3. Revision Requests & Boundary Enforcement (PATCH /api/submissions/:id)', () => {
    let submission1;

    beforeEach(async () => {
      const res = await request(app)
        .post(`/api/projects/${assignedProject._id}/submit`)
        .set('Authorization', `Bearer ${assignedStudentToken}`)
        .send({
          links: [{ label: 'Initial Version', url: 'https://github.com/alice/v1' }],
        });
      submission1 = res.body.data;
    });

    test('Requester asks for revision with no comment returns 400', async () => {
      const res = await request(app)
        .patch(`/api/submissions/${submission1.id}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          action: 'request_revision',
          comment: '',
        });

      expect(res.status).toBe(400);
    });

    test('Requester asks for revision with comment: project goes to Revision, student can submit again as revision 2', async () => {
      const revisionSpy = jest.fn();
      eventBus.on(EVENTS.REVISION_REQUESTED, revisionSpy);

      const res = await request(app)
        .patch(`/api/submissions/${submission1.id}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          action: 'request_revision',
          comment: 'Please add responsive styling for mobile viewports.',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('revision_requested');
      expect(res.body.data.requesterComment).toBe('Please add responsive styling for mobile viewports.');
      expect(res.body.data.decidedAt).toBeTruthy();

      // Project transitioned to Revision
      const proj = await Project.findById(assignedProject._id);
      expect(proj.status).toBe('Revision');

      expect(revisionSpy).toHaveBeenCalledTimes(1);

      // Student receives notification
      await new Promise((r) => setTimeout(r, 40));
      const notifs = await request(app)
        .get('/api/notifications')
        .set('Authorization', `Bearer ${assignedStudentToken}`);
      expect(notifs.body.data.items).toHaveLength(1);
      expect(notifs.body.data.items[0].type).toBe('revision.requested');

      // Student submits revision 2
      const res2 = await request(app)
        .post(`/api/projects/${assignedProject._id}/submit`)
        .set('Authorization', `Bearer ${assignedStudentToken}`)
        .send({
          links: [{ label: 'Revision 2 Link', url: 'https://github.com/alice/v2' }],
          note: 'Added full Tailwind responsive CSS grid.',
        });

      expect(res2.status).toBe(201);
      expect(res2.body.data.revisionNo).toBe(2);
      expect(res2.body.data.status).toBe('submitted');

      const proj2 = await Project.findById(assignedProject._id);
      expect(proj2.status).toBe('Submitted');
    });

    test('Revision limit boundary: task with revisionLimit 1 blocks second revision request with 409 REVISION_LIMIT_REACHED', async () => {
      // Set revisionLimit = 1 on project
      assignedProject.scopeCard.revisionLimit = 1;
      await assignedProject.save();

      // First revision request (1 of 1): Allowed
      const rev1Res = await request(app)
        .patch(`/api/submissions/${submission1.id}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          action: 'request_revision',
          comment: 'First revision requested',
        });
      expect(rev1Res.status).toBe(200);

      // Student submits revision 2
      const sub2Res = await request(app)
        .post(`/api/projects/${assignedProject._id}/submit`)
        .set('Authorization', `Bearer ${assignedStudentToken}`)
        .send({
          links: [{ label: 'V2', url: 'https://github.com/alice/v2' }],
        });
      const submission2 = sub2Res.body.data;

      // Second revision request: Blocked because revisionLimit is 1
      const rev2Res = await request(app)
        .patch(`/api/submissions/${submission2.id}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          action: 'request_revision',
          comment: 'Second revision attempt over limit',
        });

      expect(rev2Res.status).toBe(409);
      expect(rev2Res.body.error.code).toBe('REVISION_LIMIT_REACHED');
      expect(rev2Res.body.error.message).toContain('Revision limit of 1 reached');
    });

    test('Non-owner requester cannot request revision (403 FORBIDDEN)', async () => {
      const res = await request(app)
        .patch(`/api/submissions/${submission1.id}`)
        .set('Authorization', `Bearer ${otherRequesterToken}`)
        .send({
          action: 'request_revision',
          comment: 'Sneaky review attempt',
        });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('4. Acceptance Flow & Stat Updates', () => {
    let submission1;

    beforeEach(async () => {
      const res = await request(app)
        .post(`/api/projects/${assignedProject._id}/submit`)
        .set('Authorization', `Bearer ${assignedStudentToken}`)
        .send({
          links: [{ label: 'Final Code', url: 'https://github.com/alice/final' }],
          note: 'All criteria met.',
        });
      submission1 = res.body.data;
    });

    test('Accept latest submission: project Accepted, tasksCompleted goes up by one, onTimeRate updated', async () => {
      const acceptSpy = jest.fn();
      eventBus.on(EVENTS.SUBMISSION_ACCEPTED, acceptSpy);

      const res = await request(app)
        .patch(`/api/submissions/${submission1.id}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          action: 'accept',
          comment: 'Excellent work, very prompt and clean code.',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('accepted');
      expect(res.body.data.requesterComment).toBe('Excellent work, very prompt and clean code.');
      expect(res.body.data.decidedAt).toBeTruthy();

      // Project state
      const proj = await Project.findById(assignedProject._id);
      expect(proj.status).toBe('Accepted');
      expect(proj.acceptedAt).toBeTruthy();

      // Student profile stats
      const profile = await StudentProfile.findOne({ userId: assignedStudent._id });
      expect(profile.tasksCompleted).toBe(1);
      expect(profile.onTimeRate).toBe(100);

      // Event emitted
      expect(acceptSpy).toHaveBeenCalledTimes(1);
      expect(acceptSpy.mock.calls[0][0].studentId).toBe(assignedStudent._id.toString());
      expect(acceptSpy.mock.calls[0][0].isLate).toBe(false);

      // Student notification
      await new Promise((r) => setTimeout(r, 40));
      const notifs = await request(app)
        .get('/api/notifications')
        .set('Authorization', `Bearer ${assignedStudentToken}`);
      expect(notifs.body.data.items).toHaveLength(1);
      expect(notifs.body.data.items[0].type).toBe('submission.accepted');
    });

    test('Accepting again returns 409 SUBMISSION_ALREADY_ACCEPTED', async () => {
      // First accept
      await request(app)
        .patch(`/api/submissions/${submission1.id}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ action: 'accept' });

      // Second accept attempt
      const res = await request(app)
        .patch(`/api/submissions/${submission1.id}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ action: 'accept' });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('SUBMISSION_ALREADY_ACCEPTED');
    });

    test('Reviewing a non-latest submission returns 400 NOT_LATEST_SUBMISSION', async () => {
      // Requester asks for revision on sub 1
      await request(app)
        .patch(`/api/submissions/${submission1.id}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ action: 'request_revision', comment: 'Fix minor bug' });

      // Student submits revision 2
      await request(app)
        .post(`/api/projects/${assignedProject._id}/submit`)
        .set('Authorization', `Bearer ${assignedStudentToken}`)
        .send({
          links: [{ label: 'V2', url: 'https://github.com/alice/v2' }],
        });

      // Attempting to review old sub 1 again
      const res = await request(app)
        .patch(`/api/submissions/${submission1.id}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ action: 'accept' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('NOT_LATEST_SUBMISSION');
    });
  });
});

