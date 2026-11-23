import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { Project } from '../../src/models/Project.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Feedback } from '../../src/models/Feedback.js';
import { Application } from '../../src/models/Application.js';
import { Submission } from '../../src/models/Submission.js';
import { Notification } from '../../src/models/Notification.js';
import { ActivityDay } from '../../src/models/ActivityDay.js';
import { signToken } from '../../src/services/authService.js';
import { registerListeners } from '../../src/services/listeners/index.js';
import { getStudentDashboard, getRequesterDashboard } from '../../src/services/dashboardService.js';
import { istDateString } from '../../src/utils/time.js';

describe('Integration: Dashboard Aggregate Endpoints (/api/dashboard)', () => {
  let mongoReplSet;
  let app;

  let studentA;
  let studentAToken;
  let studentB;

  let requesterA;
  let requesterAToken;
  let requesterB;

  let orgA;
  let orgB;

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(mongoReplSet.getUri());

    await User.init();
    await StudentProfile.init();
    await Project.init();
    await Organisation.init();
    await Feedback.init();
    await Application.init();
    await Submission.init();
    await Notification.init();
    await ActivityDay.init();

    app = createApp();
    registerListeners();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoReplSet.stop();
  });

  beforeEach(async () => {
    await User.deleteMany({});
    await StudentProfile.deleteMany({});
    await Project.deleteMany({});
    await Organisation.deleteMany({});
    await Feedback.deleteMany({});
    await Application.deleteMany({});
    await Submission.deleteMany({});
    await Notification.deleteMany({});
    await ActivityDay.deleteMany({});

    // Seed Student A
    studentA = await User.create({
      email: 'student.a@univ.edu',
      name: 'Student A',
      passwordHash: 'hashed_password_sample_12345678',
      role: 'student',
      coinBalance: 140,
    });
    studentAToken = signToken(studentA);

    // Seed Student B
    studentB = await User.create({
      email: 'student.b@univ.edu',
      name: 'Student B',
      passwordHash: 'hashed_password_sample_12345678',
      role: 'student',
      coinBalance: 50,
    });

    // Seed Requester A
    requesterA = await User.create({
      email: 'requester.a@univ.edu',
      name: 'Requester A',
      passwordHash: 'hashed_password_sample_12345678',
      role: 'requester',
    });
    requesterAToken = signToken(requesterA);

    // Seed Requester B
    requesterB = await User.create({
      email: 'requester.b@univ.edu',
      name: 'Requester B',
      passwordHash: 'hashed_password_sample_12345678',
      role: 'requester',
    });

    // Seed Organisation A
    orgA = await Organisation.create({
      ownerId: requesterA._id,
      name: 'Solar Campus Lab',
      type: 'department',
      contactEmail: 'solar@univ.edu',
      status: 'verified',
      ratingAvg: 4.8,
      ratingCount: 12,
    });

    // Seed Organisation B
    orgB = await Organisation.create({
      ownerId: requesterB._id,
      name: 'Robotics Club',
      type: 'club',
      contactEmail: 'robotics@univ.edu',
      status: 'pending',
      ratingAvg: 0,
      ratingCount: 0,
    });
  });

  describe('1. GET /api/dashboard/student', () => {
    it('returns 401 when unauthenticated', async () => {
      const res = await request(app).get('/api/dashboard/student');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('returns 403 when called by a non-student user (requester)', async () => {
      const res = await request(app)
        .get('/api/dashboard/student')
        .set('Authorization', `Bearer ${requesterAToken}`);
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('seeds a realistic scenario and asserts every single field', async () => {
      const now = new Date();
      const dueDateNear = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000); // 3 days
      const dueDateFar = new Date(now.getTime() + 15 * 24 * 60 * 60 * 1000); // 15 days

      // 1. Streak activity for Student A
      const todayStr = istDateString(now);
      await ActivityDay.create({
        userId: studentA._id,
        date: todayStr,
        count: 2,
        actions: ['task_submitted', 'application_created'],
      });

      // 2. Active tasks assigned to Student A
      await Project.create({
        orgId: orgA._id,
        createdBy: requesterA._id,
        status: 'Assigned',
        assignedTo: studentA._id,
        scopeCard: {
          title: 'Design Solar Telemetry UI',
          dueDate: dueDateNear,
        },
      });

      await Project.create({
        orgId: orgA._id,
        createdBy: requesterA._id,
        status: 'Submitted',
        assignedTo: studentA._id,
        scopeCard: {
          title: 'Implement Microgrid Inverter API',
          dueDate: dueDateFar,
        },
      });

      await Project.create({
        orgId: orgA._id,
        createdBy: requesterA._id,
        status: 'Revision',
        assignedTo: studentA._id,
        scopeCard: {
          title: 'Refactor Battery Sensor Driver',
          dueDate: dueDateNear,
        },
      });

      // 3. Accepted task where Student A has not given feedback yet
      const acceptedTaskNoFeedback = await Project.create({
        orgId: orgA._id,
        createdBy: requesterA._id,
        status: 'Accepted',
        assignedTo: studentA._id,
        acceptedAt: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000),
        scopeCard: {
          title: 'Deploy Battery Dashboard Worker',
          dueDate: new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000),
        },
      });

      // 4. Accepted task where Student A has ALREADY given feedback
      const acceptedTaskWithFeedback = await Project.create({
        orgId: orgA._id,
        createdBy: requesterA._id,
        status: 'Accepted',
        assignedTo: studentA._id,
        acceptedAt: new Date(now.getTime() - 4 * 24 * 60 * 60 * 1000),
        scopeCard: {
          title: 'Write Solar Telemetry Tests',
          dueDate: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000),
        },
      });
      await Feedback.create({
        projectId: acceptedTaskWithFeedback._id,
        fromUserId: studentA._id,
        toUserId: requesterA._id,
        fromRole: 'student',
        ratings: { clarity: 5, responsiveness: 4, fairness: 5 },
        overall: 4.7,
        tags: ['strong_communication'],
        comment: 'Great project!',
        revealAt: new Date(),
        revealedAt: new Date(),
      });

      // 5. Applications for Student A
      const targetProject1 = await Project.create({
        orgId: orgA._id,
        createdBy: requesterA._id,
        status: 'Published',
        scopeCard: { title: 'Audit Campus Energy Usage' },
      });
      const app1 = await Application.create({
        projectId: targetProject1._id,
        studentId: studentA._id,
        status: 'applied',
        note: 'Interested in sustainability',
        createdAt: new Date(now.getTime() - 10000),
      });

      // 6. Notifications for Student A
      await Notification.create({
        userId: studentA._id,
        type: 'project_assigned',
        title: 'New assignment',
        message: 'You have been assigned',
        readAt: null,
      });
      await Notification.create({
        userId: studentA._id,
        type: 'feedback_revealed',
        title: 'Feedback revealed',
        message: 'Requester reviewed your work',
        readAt: null,
      });
      await Notification.create({
        userId: studentA._id,
        type: 'old_notif',
        title: 'Already read',
        message: 'Already read message',
        readAt: new Date(),
      });

      // 7. Feedback received by Student A (revealed)
      await Feedback.create({
        projectId: acceptedTaskNoFeedback._id,
        fromUserId: requesterA._id,
        toUserId: studentA._id,
        fromRole: 'requester',
        ratings: { quality: 5, communication: 5, timeliness: 5 },
        overall: 5.0,
        tags: ['high_quality_work'],
        comment: 'Exceptional work delivered ahead of time!',
        revealAt: new Date(),
        revealedAt: new Date(),
      });

      // Query the endpoint
      const res = await request(app)
        .get('/api/dashboard/student')
        .set('Authorization', `Bearer ${studentAToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const d = res.body.data;

      // Assert wallet balance
      expect(d.wallet.balance).toBe(140);
      expect(d.walletBalance).toBe(140);

      // Assert streak
      expect(d.streak).toBeDefined();
      expect(d.streak.activeToday).toBe(true);
      expect(d.streak.current).toBeGreaterThanOrEqual(1);

      // Assert activeTasks (Assigned, Submitted, Revision)
      expect(d.activeTasks).toHaveLength(3);
      const activeTitles = d.activeTasks.map((t) => t.title);
      expect(activeTitles).toContain('Design Solar Telemetry UI');
      expect(activeTitles).toContain('Implement Microgrid Inverter API');
      expect(activeTitles).toContain('Refactor Battery Sensor Driver');
      for (const t of d.activeTasks) {
        expect(t.id).toBeDefined();
        expect(t.title).toBeDefined();
        expect(['Assigned', 'Submitted', 'Revision']).toContain(t.status);
        expect(t.dueDate).toBeDefined();
      }

      // Assert recentApplications (latest 10 with status and task title)
      expect(d.recentApplications).toHaveLength(1);
      expect(d.recentApplications[0].id).toBe(app1._id.toString());
      expect(d.recentApplications[0].status).toBe('applied');
      expect(d.recentApplications[0].taskTitle).toBe('Audit Campus Energy Usage');

      // Assert upcomingDeadlines (due within 7 days)
      // dueDateNear is in 3 days, dueDateFar is in 15 days
      expect(d.upcomingDeadlines).toHaveLength(2);
      const upcomingTitles = d.upcomingDeadlines.map((t) => t.title);
      expect(upcomingTitles).toContain('Design Solar Telemetry UI');
      expect(upcomingTitles).toContain('Refactor Battery Sensor Driver');
      expect(upcomingTitles).not.toContain('Implement Microgrid Inverter API');

      // Assert unreadNotifications
      expect(d.unreadNotifications).toBe(2);
      expect(d.unreadNotificationsCount).toBe(2);

      // Assert recentFeedback (latest 3 revealed)
      expect(d.recentFeedback).toHaveLength(1);
      expect(d.recentFeedback[0].fromRole).toBe('requester');
      expect(d.recentFeedback[0].overall).toBe(5);
      expect(d.recentFeedback[0].comment).toContain('Exceptional work');

      // Assert feedbackToGive (Accepted tasks where student has not reviewed yet)
      expect(d.feedbackToGive).toHaveLength(1);
      expect(d.feedbackToGive[0].id).toBe(acceptedTaskNoFeedback._id.toString());
      expect(d.feedbackToGive[0].title).toBe('Deploy Battery Dashboard Worker');
      expect(d.feedbackToGive[0].status).toBe('Accepted');
    });

    it('asserts that another user data never appears in student dashboard', async () => {
      // Create tasks and applications specifically for Student B
      const studentBTask = await Project.create({
        orgId: orgB._id,
        createdBy: requesterB._id,
        status: 'Assigned',
        assignedTo: studentB._id,
        scopeCard: { title: 'Student B Private Task' },
      });

      const otherProject = await Project.create({
        orgId: orgB._id,
        createdBy: requesterB._id,
        status: 'Published',
        scopeCard: { title: 'Student B Target' },
      });

      await Application.create({
        projectId: otherProject._id,
        studentId: studentB._id,
        status: 'applied',
      });

      await Notification.create({
        userId: studentB._id,
        type: 'alert',
        title: 'Student B Secret Alert',
        message: 'Secret',
        readAt: null,
      });

      await Feedback.create({
        projectId: studentBTask._id,
        fromUserId: requesterB._id,
        toUserId: studentB._id,
        fromRole: 'requester',
        ratings: { quality: 3, communication: 3, timeliness: 3 },
        overall: 3.0,
        comment: 'Confidential review for B',
        revealAt: new Date(),
        revealedAt: new Date(),
      });

      // Call dashboard as Student A
      const res = await request(app)
        .get('/api/dashboard/student')
        .set('Authorization', `Bearer ${studentAToken}`);

      expect(res.status).toBe(200);
      const d = res.body.data;

      // Student A must have 0 of Student B's data
      expect(d.activeTasks).toHaveLength(0);
      expect(d.recentApplications).toHaveLength(0);
      expect(d.upcomingDeadlines).toHaveLength(0);
      expect(d.unreadNotifications).toBe(0);
      expect(d.recentFeedback).toHaveLength(0);
      expect(d.feedbackToGive).toHaveLength(0);
    });
  });

  describe('2. GET /api/dashboard/requester', () => {
    it('returns 401 when unauthenticated', async () => {
      const res = await request(app).get('/api/dashboard/requester');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('returns 403 when called by a non-requester user (student)', async () => {
      const res = await request(app)
        .get('/api/dashboard/requester')
        .set('Authorization', `Bearer ${studentAToken}`);
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('seeds a realistic scenario and asserts every single field', async () => {
      const now = new Date();

      // 1. Projects across various statuses for Requester A
      await Project.create({
        orgId: orgA._id,
        createdBy: requesterA._id,
        status: 'Draft',
        scopeCard: { title: 'Draft Project 1' },
      });

      const pubTask1 = await Project.create({
        orgId: orgA._id,
        createdBy: requesterA._id,
        status: 'Published',
        scopeCard: {
          title: 'Published Project 1',
          dueDate: new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000),
        },
      });

      const pubTask2 = await Project.create({
        orgId: orgA._id,
        createdBy: requesterA._id,
        status: 'Published',
        scopeCard: {
          title: 'Published Project 2',
          dueDate: new Date(now.getTime() + 12 * 24 * 60 * 60 * 1000),
        },
      });

      // Applications on published projects
      await Application.create({
        projectId: pubTask1._id,
        studentId: studentA._id,
        status: 'applied',
      });
      await Application.create({
        projectId: pubTask1._id,
        studentId: studentB._id,
        status: 'applied',
      });

      // 2. Task in Submitted status with submissions (reviewQueue)
      const submittedTask = await Project.create({
        orgId: orgA._id,
        createdBy: requesterA._id,
        status: 'Submitted',
        assignedTo: studentA._id,
        scopeCard: {
          title: 'Telemetry Codebase Submitted',
          dueDate: new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000),
        },
      });

      await Submission.create({
        projectId: submittedTask._id,
        studentId: studentA._id,
        revisionNo: 1,
        links: [{ label: 'PR #1', url: 'https://github.com/org/repo/pull/1' }],
      });
      const sub2 = await Submission.create({
        projectId: submittedTask._id,
        studentId: studentA._id,
        revisionNo: 2,
        links: [{ label: 'PR #2', url: 'https://github.com/org/repo/pull/2' }],
      });

      // 3. Accepted task where Requester A has not given feedback
      const acceptedTaskNoFeedback = await Project.create({
        orgId: orgA._id,
        createdBy: requesterA._id,
        status: 'Accepted',
        assignedTo: studentA._id,
        acceptedAt: new Date(now.getTime() - 24 * 60 * 60 * 1000),
        scopeCard: { title: 'Accepted Task Awaiting Requester Review' },
      });

      // 4. Accepted task where Requester A HAS given feedback
      const acceptedTaskReviewed = await Project.create({
        orgId: orgA._id,
        createdBy: requesterA._id,
        status: 'Accepted',
        assignedTo: studentA._id,
        acceptedAt: new Date(now.getTime() - 48 * 60 * 60 * 1000),
        scopeCard: { title: 'Accepted Task Already Reviewed' },
      });
      await Feedback.create({
        projectId: acceptedTaskReviewed._id,
        fromUserId: requesterA._id,
        toUserId: studentA._id,
        fromRole: 'requester',
        ratings: { quality: 5, communication: 5, timeliness: 5 },
        overall: 5.0,
        comment: 'Great work',
        revealAt: new Date(),
      });

      // Query the endpoint
      const res = await request(app)
        .get('/api/dashboard/requester')
        .set('Authorization', `Bearer ${requesterAToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const d = res.body.data;

      // Assert task counts by status
      expect(d.taskCounts).toBeDefined();
      expect(d.taskCounts.Draft).toBe(1);
      expect(d.taskCounts.Published).toBe(2);
      expect(d.taskCounts.Assigned).toBe(0);
      expect(d.taskCounts.Submitted).toBe(1);
      expect(d.taskCounts.Revision).toBe(0);
      expect(d.taskCounts.Accepted).toBe(2);
      expect(d.taskCounts.Closed).toBe(0);

      // Assert publishedTasks with applicantCount
      expect(d.publishedTasks).toHaveLength(2);
      const pub1 = d.publishedTasks.find((t) => t.id === pubTask1._id.toString());
      const pub2 = d.publishedTasks.find((t) => t.id === pubTask2._id.toString());
      expect(pub1).toBeDefined();
      expect(pub1.applicantCount).toBe(2);
      expect(pub2).toBeDefined();
      expect(pub2.applicantCount).toBe(0);

      // Assert reviewQueue
      expect(d.reviewQueue).toHaveLength(1);
      expect(d.reviewQueue[0].id).toBe(submittedTask._id.toString());
      expect(d.reviewQueue[0].title).toBe('Telemetry Codebase Submitted');
      expect(d.reviewQueue[0].status).toBe('Submitted');
      expect(d.reviewQueue[0].latestSubmissionId).toBe(sub2._id.toString());

      // Assert feedbackToGive
      expect(d.feedbackToGive).toHaveLength(1);
      expect(d.feedbackToGive[0].id).toBe(acceptedTaskNoFeedback._id.toString());
      expect(d.feedbackToGive[0].title).toBe('Accepted Task Awaiting Requester Review');

      // Assert organisation status and rating
      expect(d.organisation).toBeDefined();
      expect(d.organisation.id).toBe(orgA._id.toString());
      expect(d.organisation.name).toBe('Solar Campus Lab');
      expect(d.organisation.status).toBe('verified');
      expect(d.organisation.ratingAvg).toBe(4.8);
      expect(d.organisation.ratingCount).toBe(12);
      expect(d.organisation.rating.average).toBe(4.8);
      expect(d.organisation.rating.count).toBe(12);
    });

    it('asserts that another requester data never appears', async () => {
      // Create tasks for Requester B
      await Project.create({
        orgId: orgB._id,
        createdBy: requesterB._id,
        status: 'Published',
        scopeCard: { title: 'Requester B Only Project' },
      });

      await Project.create({
        orgId: orgB._id,
        createdBy: requesterB._id,
        status: 'Submitted',
        scopeCard: { title: 'Requester B Queue Task' },
      });

      // Call dashboard as Requester A (who has no projects)
      const res = await request(app)
        .get('/api/dashboard/requester')
        .set('Authorization', `Bearer ${requesterAToken}`);

      expect(res.status).toBe(200);
      const d = res.body.data;

      expect(d.taskCounts.Published).toBe(0);
      expect(d.taskCounts.Submitted).toBe(0);
      expect(d.publishedTasks).toHaveLength(0);
      expect(d.reviewQueue).toHaveLength(0);
      expect(d.feedbackToGive).toHaveLength(0);
      expect(d.organisation.id).toBe(orgA._id.toString());
    });
  });

  describe('3. Database Query Count Efficiency (O(1) Constant Queries)', () => {
    /**
     * Helper to run an async operation and count database queries executed by Mongoose.
     */
    const countMongooseQueries = async (fn) => {
      let queryCount = 0;
      mongoose.set('debug', () => {
        queryCount += 1;
      });

      try {
        const result = await fn();
        return { result, queryCount };
      } finally {
        mongoose.set('debug', false);
      }
    };

    it('student dashboard query count stays constant as active tasks, applications, and feedback scale', async () => {
      const now = new Date();

      // Seed small data: 1 task, 1 app, 1 notification, 1 feedback
      const smallTask = await Project.create({
        orgId: orgA._id,
        createdBy: requesterA._id,
        status: 'Assigned',
        assignedTo: studentA._id,
        scopeCard: { title: 'Small 1', dueDate: new Date(now.getTime() + 86400000) },
      });
      await Application.create({
        projectId: smallTask._id,
        studentId: studentA._id,
        status: 'applied',
      });
      await Notification.create({
        userId: studentA._id,
        type: 'test',
        title: 'T1',
        message: 'M1',
      });
      await Feedback.create({
        projectId: smallTask._id,
        fromUserId: requesterA._id,
        toUserId: studentA._id,
        fromRole: 'requester',
        ratings: { quality: 5, communication: 5, timeliness: 5 },
        overall: 5,
        revealAt: now,
        revealedAt: now,
      });

      const { queryCount: countSmall } = await countMongooseQueries(async () => {
        return getStudentDashboard(studentA, now);
      });

      expect(countSmall).toBeGreaterThan(0);

      // Now scale up: add 10 more tasks, 10 more applications, 10 more notifications, 10 more feedbacks
      for (let i = 2; i <= 10; i++) {
        const p = await Project.create({
          orgId: orgA._id,
          createdBy: requesterA._id,
          status: i % 2 === 0 ? 'Submitted' : 'Revision',
          assignedTo: studentA._id,
          scopeCard: { title: `Task Large ${i}`, dueDate: new Date(now.getTime() + 86400000 * (i % 5 + 1)) },
        });
        await Application.create({
          projectId: p._id,
          studentId: studentA._id,
          status: 'applied',
        });
        await Notification.create({
          userId: studentA._id,
          type: 'test',
          title: `T${i}`,
          message: `M${i}`,
        });
        await Feedback.create({
          projectId: p._id,
          fromUserId: requesterA._id,
          toUserId: studentA._id,
          fromRole: 'requester',
          ratings: { quality: 4, communication: 4, timeliness: 4 },
          overall: 4,
          revealAt: now,
          revealedAt: now,
        });
      }

      const { queryCount: countLarge } = await countMongooseQueries(async () => {
        return getStudentDashboard(studentA, now);
      });

      // Assert that query count did NOT increase with 10x data
      expect(countLarge).toBe(countSmall);
    });

    it('requester dashboard query count stays constant as projects and applications scale', async () => {
      const now = new Date();

      // Seed small data: 1 published, 1 submitted
      const pubTask = await Project.create({
        orgId: orgA._id,
        createdBy: requesterA._id,
        status: 'Published',
        scopeCard: { title: 'P1', dueDate: new Date(now.getTime() + 86400000) },
      });
      await Application.create({
        projectId: pubTask._id,
        studentId: studentA._id,
        status: 'applied',
      });
      const subTask = await Project.create({
        orgId: orgA._id,
        createdBy: requesterA._id,
        status: 'Submitted',
        scopeCard: { title: 'S1', dueDate: new Date(now.getTime() + 86400000) },
      });
      await Submission.create({
        projectId: subTask._id,
        studentId: studentA._id,
        revisionNo: 1,
        links: [{ label: 'L1', url: 'https://example.com/1' }],
      });

      const { queryCount: countSmall } = await countMongooseQueries(async () => {
        return getRequesterDashboard(requesterA, now);
      });

      expect(countSmall).toBeGreaterThan(0);

      // Now scale up: add 15 more projects with applications and submissions
      for (let i = 2; i <= 15; i++) {
        const pPub = await Project.create({
          orgId: orgA._id,
          createdBy: requesterA._id,
          status: 'Published',
          scopeCard: { title: `Pub Large ${i}`, dueDate: new Date(now.getTime() + 86400000 * 2) },
        });
        await Application.create({
          projectId: pPub._id,
          studentId: studentA._id,
          status: 'applied',
        });
        const pSub = await Project.create({
          orgId: orgA._id,
          createdBy: requesterA._id,
          status: 'Submitted',
          scopeCard: { title: `Sub Large ${i}`, dueDate: new Date(now.getTime() + 86400000 * 2) },
        });
        await Submission.create({
          projectId: pSub._id,
          studentId: studentA._id,
          revisionNo: 1,
          links: [{ label: `L${i}`, url: 'https://example.com' }],
        });
      }

      const { queryCount: countLarge } = await countMongooseQueries(async () => {
        return getRequesterDashboard(requesterA, now);
      });

      // Assert that query count did NOT increase with 15x data
      expect(countLarge).toBe(countSmall);
    });
  });
});
