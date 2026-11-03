import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { Organisation } from '../../src/models/Organisation.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { Project } from '../../src/models/Project.js';
import { Feedback } from '../../src/models/Feedback.js';
import { on, EVENTS } from '../../src/utils/events.js';
import { revealDueFeedback } from '../../src/services/feedbackService.js';

describe('Integration: Two-Way Blind Feedback and Reveal', () => {
  let mongoServer;
  let app;

  let requesterUser;
  let requesterCookie;
  let studentUser;
  let studentCookie;
  let thirdCookie;

  let org;
  let acceptedProject;

  const registerUser = async (email, role, name = 'User') => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        email,
        password: 'Password123!',
        name,
        role,
      });
    expect(res.status).toBe(201);
    const cookie = res.headers['set-cookie'];
    const user = await User.findOne({ email });
    return { user, cookie };
  };

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    app = createApp();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    // Clear collections
    const collections = mongoose.connection.collections;
    for (const key of Object.keys(collections)) {
      await collections[key].deleteMany({});
    }

    // 1. Setup Requester & verified Organisation
    const reqData = await registerUser('requester@skillbridge.edu', 'requester', 'Requester Lead');
    requesterUser = reqData.user;
    requesterCookie = reqData.cookie;

    org = await Organisation.create({
      ownerId: requesterUser._id,
      name: 'Campus Robotics Club',
      type: 'club',
      contactEmail: 'robotics@skillbridge.edu',
      status: 'verified',
      ratingAvg: 0,
      ratingCount: 0,
    });

    // 2. Setup Student & Profile
    const studentData = await registerUser('student@skillbridge.edu', 'student', 'Student Builder');
    studentUser = studentData.user;
    studentCookie = studentData.cookie;

    await StudentProfile.findOneAndUpdate(
      { userId: studentUser._id },
      {
        bio: 'Passionate student embedded systems developer',
        ratingAvg: 0,
        ratingCount: 0,
        tasksCompleted: 1,
      },
      { upsert: true, new: true }
    );

    // 3. Setup Third User (Unrelated Student)
    const thirdData = await registerUser('third@skillbridge.edu', 'student', 'Third Party');
    thirdCookie = thirdData.cookie;

    // 4. Create an Accepted Project
    acceptedProject = await Project.create({
      orgId: org._id,
      createdBy: requesterUser._id,
      status: 'Accepted',
      assignedTo: studentUser._id,
      assignedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
      acceptedAt: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000),
      scopeCard: {
        title: 'Autonomous Navigation Firmware',
        summary: 'Implement SLAM algorithms on micro-controller.',
        deliverable: 'C++ firmware repository',
        acceptanceCriteria: ['Pass unit tests', 'Drive 5 meters'],
        skills: [{ name: 'python', level: 3 }],
        effortHours: 15,
        dueDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
        revisionLimit: 2,
      },
    });
  });

  describe('1. Dimension Validation and Error Handling', () => {
    test('Student using requester dimensions (quality, communication, timeliness): 400', async () => {
      const res = await request(app)
        .post(`/api/projects/${acceptedProject._id}/feedback`)
        .set('Cookie', studentCookie)
        .send({
          ratings: {
            quality: 5,
            communication: 5,
            timeliness: 5,
          },
          comment: 'Wrong dimensions for student',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INVALID_RATING_DIMENSIONS');
    });

    test('Requester using student dimensions (clarity, responsiveness, fairness): 400', async () => {
      const res = await request(app)
        .post(`/api/projects/${acceptedProject._id}/feedback`)
        .set('Cookie', requesterCookie)
        .send({
          ratings: {
            clarity: 5,
            responsiveness: 5,
            fairness: 5,
          },
          comment: 'Wrong dimensions for requester',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INVALID_RATING_DIMENSIONS');
    });

    test('Missing rating dimensions: 400', async () => {
      const res = await request(app)
        .post(`/api/projects/${acceptedProject._id}/feedback`)
        .set('Cookie', studentCookie)
        .send({
          ratings: {
            clarity: 5,
            responsiveness: 4,
          },
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INVALID_RATING_DIMENSIONS');
    });

    test('Rating value outside 1-5 range: 400', async () => {
      const res = await request(app)
        .post(`/api/projects/${acceptedProject._id}/feedback`)
        .set('Cookie', studentCookie)
        .send({
          ratings: {
            clarity: 6,
            responsiveness: 4,
            fairness: 5,
          },
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    test('Invalid feedback tag: 400', async () => {
      const res = await request(app)
        .post(`/api/projects/${acceptedProject._id}/feedback`)
        .set('Cookie', studentCookie)
        .send({
          ratings: {
            clarity: 5,
            responsiveness: 5,
            fairness: 5,
          },
          tags: ['fabricated_tag_that_does_not_exist'],
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    test('Feedback on a project that is not Accepted: 409', async () => {
      const assignedProj = await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Assigned',
        assignedTo: studentUser._id,
        scopeCard: {
          title: 'Unaccepted Task',
          summary: 'Still in progress',
          deliverable: 'WIP',
          acceptanceCriteria: ['None'],
          effortHours: 5,
        },
      });

      const res = await request(app)
        .post(`/api/projects/${assignedProj._id}/feedback`)
        .set('Cookie', studentCookie)
        .send({
          ratings: {
            clarity: 5,
            responsiveness: 5,
            fairness: 5,
          },
        });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('PROJECT_NOT_ACCEPTED');
    });

    test('Third user submitting or viewing feedback: 403', async () => {
      const postRes = await request(app)
        .post(`/api/projects/${acceptedProject._id}/feedback`)
        .set('Cookie', thirdCookie)
        .send({
          ratings: {
            clarity: 5,
            responsiveness: 5,
            fairness: 5,
          },
        });

      expect(postRes.status).toBe(403);
      expect(postRes.body.success).toBe(false);
      expect(postRes.body.error.code).toBe('FORBIDDEN');

      const getRes = await request(app)
        .get(`/api/projects/${acceptedProject._id}/feedback`)
        .set('Cookie', thirdCookie);

      expect(getRes.status).toBe(403);
      expect(getRes.body.success).toBe(false);
      expect(getRes.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('2. Blind Behavior Before and After Mutual Submission', () => {
    test('Happy path: student posts feedback, blind reveal hides text until requester posts, project closes and aggregates update', async () => {
      const submittedEvents = [];
      const revealedEvents = [];

      const unsubSub = on(EVENTS.FEEDBACK_SUBMITTED, (payload) => submittedEvents.push(payload));
      const unsubRev = on(EVENTS.FEEDBACK_REVEALED, (payload) => revealedEvents.push(payload));

      // 1. Student posts feedback on Accepted task: 201
      const studentPostRes = await request(app)
        .post(`/api/projects/${acceptedProject._id}/feedback`)
        .set('Cookie', studentCookie)
        .send({
          ratings: {
            clarity: 5,
            responsiveness: 4,
            fairness: 5,
          },
          tags: ['clear_requirements', 'prompt_feedback'],
          comment: 'Very supportive supervisor throughout the sprint.',
        });

      expect(studentPostRes.status).toBe(201);
      expect(studentPostRes.body.success).toBe(true);
      expect(studentPostRes.body.data.overall).toBe(4.7);
      expect(studentPostRes.body.data.fromRole).toBe('student');
      expect(studentPostRes.body.data.revealedAt).toBeNull();

      expect(submittedEvents).toHaveLength(1);
      expect(submittedEvents[0].fromRole).toBe('student');
      expect(revealedEvents).toHaveLength(0); // Not revealed yet

      // Verify project is still Accepted
      const projectAfterStudent = await Project.findById(acceptedProject._id);
      expect(projectAfterStudent.status).toBe('Accepted');

      // Verify organisation aggregates have NOT updated yet
      const orgBeforeReveal = await Organisation.findById(org._id);
      expect(orgBeforeReveal.ratingCount).toBe(0);
      expect(orgBeforeReveal.ratingAvg).toBe(0);

      // 2. GET /api/projects/:id/feedback as the student
      const studentGetRes = await request(app)
        .get(`/api/projects/${acceptedProject._id}/feedback`)
        .set('Cookie', studentCookie);

      expect(studentGetRes.status).toBe(200);
      expect(studentGetRes.body.success).toBe(true);
      expect(studentGetRes.body.data.revealed).toBe(false);
      expect(studentGetRes.body.data.myFeedback).toBeDefined();
      expect(studentGetRes.body.data.myFeedback.comment).toBe('Very supportive supervisor throughout the sprint.');
      expect(studentGetRes.body.data.counterpartSubmitted).toBe(false);
      expect(studentGetRes.body.data.counterpartFeedback).toBeNull();

      // 3. GET /api/projects/:id/feedback as the requester (before submitting)
      const requesterGetBeforeRes = await request(app)
        .get(`/api/projects/${acceptedProject._id}/feedback`)
        .set('Cookie', requesterCookie);

      expect(requesterGetBeforeRes.status).toBe(200);
      expect(requesterGetBeforeRes.body.success).toBe(true);
      expect(requesterGetBeforeRes.body.data.revealed).toBe(false);
      expect(requesterGetBeforeRes.body.data.myFeedback).toBeNull();
      expect(requesterGetBeforeRes.body.data.counterpartSubmitted).toBe(true);
      expect(requesterGetBeforeRes.body.data.counterpartFeedback).toBeNull();
      // Crucial blind rule: counterpart review text must NOT appear in the response payload
      expect(JSON.stringify(requesterGetBeforeRes.body)).not.toContain('Very supportive supervisor');

      // 4. Student posting again: 409 ALREADY_SUBMITTED
      const studentDuplicateRes = await request(app)
        .post(`/api/projects/${acceptedProject._id}/feedback`)
        .set('Cookie', studentCookie)
        .send({
          ratings: {
            clarity: 4,
            responsiveness: 4,
            fairness: 4,
          },
        });

      expect(studentDuplicateRes.status).toBe(409);
      expect(studentDuplicateRes.body.success).toBe(false);
      expect(studentDuplicateRes.body.error.code).toBe('ALREADY_SUBMITTED');

      // 5. Requester posts their review (quality, communication, timeliness): 201
      const requesterPostRes = await request(app)
        .post(`/api/projects/${acceptedProject._id}/feedback`)
        .set('Cookie', requesterCookie)
        .send({
          ratings: {
            quality: 5,
            communication: 5,
            timeliness: 4,
          },
          tags: ['high_quality_work', 'reliable'],
          comment: 'Outstanding delivery and clean architecture.',
        });

      expect(requesterPostRes.status).toBe(201);
      expect(requesterPostRes.body.success).toBe(true);
      expect(requesterPostRes.body.data.overall).toBe(4.7);
      expect(requesterPostRes.body.data.fromRole).toBe('requester');
      expect(requesterPostRes.body.data.revealedAt).not.toBeNull();

      expect(submittedEvents).toHaveLength(2);
      expect(revealedEvents).toHaveLength(1); // feedback.revealed emitted!
      expect(revealedEvents[0].projectId).toBe(acceptedProject._id.toString());

      // 6. Project is now Closed via state machine
      const projectAfterBoth = await Project.findById(acceptedProject._id);
      expect(projectAfterBoth.status).toBe('Closed');
      expect(projectAfterBoth.closedAt).not.toBeNull();

      // 7. GET /api/projects/:id/feedback as student: both reviews now visible
      const studentGetAfterRes = await request(app)
        .get(`/api/projects/${acceptedProject._id}/feedback`)
        .set('Cookie', studentCookie);

      expect(studentGetAfterRes.status).toBe(200);
      expect(studentGetAfterRes.body.data.revealed).toBe(true);
      expect(studentGetAfterRes.body.data.counterpartSubmitted).toBe(true);
      expect(studentGetAfterRes.body.data.counterpartFeedback).not.toBeNull();
      expect(studentGetAfterRes.body.data.counterpartFeedback.comment).toBe('Outstanding delivery and clean architecture.');
      expect(studentGetAfterRes.body.data.counterpartFeedback.overall).toBe(4.7);

      // 8. GET /api/projects/:id/feedback as requester: both reviews visible
      const requesterGetAfterRes = await request(app)
        .get(`/api/projects/${acceptedProject._id}/feedback`)
        .set('Cookie', requesterCookie);

      expect(requesterGetAfterRes.status).toBe(200);
      expect(requesterGetAfterRes.body.data.revealed).toBe(true);
      expect(requesterGetAfterRes.body.data.counterpartSubmitted).toBe(true);
      expect(requesterGetAfterRes.body.data.counterpartFeedback).not.toBeNull();
      expect(requesterGetAfterRes.body.data.counterpartFeedback.comment).toBe('Very supportive supervisor throughout the sprint.');

      // 9. Aggregates check
      // Student received requester's review (overall: 4.7)
      const studentProfileAfter = await StudentProfile.findOne({ userId: studentUser._id });
      expect(studentProfileAfter.ratingCount).toBe(1);
      expect(studentProfileAfter.ratingAvg).toBe(4.7);

      // Organisation received student's review (overall: 4.7)
      const orgAfter = await Organisation.findById(org._id);
      expect(orgAfter.ratingCount).toBe(1);
      expect(orgAfter.ratingAvg).toBe(4.7);

      unsubSub();
      unsubRev();
    });
  });

  describe('3. Timed Reveal via revealDueFeedback (Injected Clock)', () => {
    test('reveals single review after 7 days, closes project and updates aggregates', async () => {
      const revealedEvents = [];
      const unsub = on(EVENTS.FEEDBACK_REVEALED, (payload) => revealedEvents.push(payload));

      // Student submits review
      const res = await request(app)
        .post(`/api/projects/${acceptedProject._id}/feedback`)
        .set('Cookie', studentCookie)
        .send({
          ratings: {
            clarity: 4,
            responsiveness: 4,
            fairness: 4,
          },
          tags: ['supportive'],
          comment: 'Good experience overall.',
        });

      expect(res.status).toBe(201);
      expect(res.body.data.overall).toBe(4.0);

      // Check feedback stored revealAt
      const feedback = await Feedback.findById(res.body.data.id);
      expect(feedback.revealedAt).toBeNull();
      const expectedRevealAt = new Date(feedback.createdAt.getTime() + 7 * 24 * 60 * 60 * 1000);
      expect(new Date(feedback.revealAt).toISOString()).toBe(expectedRevealAt.toISOString());

      // 6 days later: revealDueFeedback does NOT reveal it yet
      const sixDaysLater = new Date(feedback.createdAt.getTime() + 6 * 24 * 60 * 60 * 1000);
      const earlyResult = await revealDueFeedback(sixDaysLater);
      expect(earlyResult.revealedCount).toBe(0);
      expect(earlyResult.projectsClosed).toBe(0);

      // 7 days + 1 hour later: revealDueFeedback reveals it!
      const sevenDaysLater = new Date(feedback.createdAt.getTime() + 7 * 24 * 60 * 60 * 1000 + 3600000);
      const dueResult = await revealDueFeedback(sevenDaysLater);
      expect(dueResult.revealedCount).toBe(1);
      expect(dueResult.projectsClosed).toBe(1);

      // Verify feedback doc now has revealedAt
      const updatedFeedback = await Feedback.findById(feedback._id);
      expect(updatedFeedback.revealedAt).not.toBeNull();

      // Verify project is Closed
      const updatedProject = await Project.findById(acceptedProject._id);
      expect(updatedProject.status).toBe('Closed');

      // Verify Organisation rating was updated from the student's review (overall: 4.0)
      const updatedOrg = await Organisation.findById(org._id);
      expect(updatedOrg.ratingCount).toBe(1);
      expect(updatedOrg.ratingAvg).toBe(4.0);

      // Event was emitted
      expect(revealedEvents).toHaveLength(1);
      expect(revealedEvents[0].projectId).toBe(acceptedProject._id.toString());

      unsub();
    });
  });
});
