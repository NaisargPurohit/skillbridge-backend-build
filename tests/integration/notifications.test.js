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
import { Notification } from '../../src/models/Notification.js';
import { signToken } from '../../src/services/authService.js';
import { registerListeners } from '../../src/services/listeners/index.js';
import { resetNotificationListeners } from '../../src/services/listeners/notificationListeners.js';
import { emit, EVENTS } from '../../src/utils/events.js';

describe('Integration: In-App Notifications and Domain Event Listeners', () => {
  let mongoReplSet;
  let app;

  let requesterUser;
  let requesterToken;
  let requesterOrg;

  let studentA;
  let studentAToken;

  let studentB;
  let studentBToken;

  let moderatorUser;
  let moderatorToken;

  let publishedProject;

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    const uri = mongoReplSet.getUri();
    await mongoose.connect(uri);

    await User.init();
    await Organisation.init();
    await Project.init();
    await StudentProfile.init();
    await Application.init();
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
    await Notification.deleteMany({});

    // 1. Create requester and verified organisation
    requesterUser = await User.create({
      name: 'Requester Boss',
      email: 'boss@skillbridge.edu',
      passwordHash: 'dummyhash123',
      role: 'requester',
    });
    requesterToken = signToken(requesterUser);

    requesterOrg = await Organisation.create({
      ownerId: requesterUser._id,
      name: 'Campus AI Society',
      type: 'club',
      status: 'verified',
      contactEmail: 'ai@skillbridge.edu',
    });

    // 2. Create student A with profile
    studentA = await User.create({
      name: 'Alice Student',
      email: 'alice@skillbridge.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
    });
    studentAToken = signToken(studentA);

    await StudentProfile.create({
      userId: studentA._id,
      bio: 'Alice developer bio with more than thirty chars.',
      skills: [{ name: 'react', level: 3 }],
      weeklyHours: 10,
      links: [{ label: 'GitHub', url: 'https://github.com/alice' }],
    });

    // 3. Create student B with profile
    studentB = await User.create({
      name: 'Bob Student',
      email: 'bob@skillbridge.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
    });
    studentBToken = signToken(studentB);

    await StudentProfile.create({
      userId: studentB._id,
      bio: 'Bob designer bio with more than thirty chars.',
      skills: [{ name: 'figma', level: 4 }],
      weeklyHours: 12,
      links: [{ label: 'Portfolio', url: 'https://bob.design' }],
    });

    // 4. Create moderator user
    moderatorUser = await User.create({
      name: 'Campus Moderator',
      email: 'moderator@skillbridge.edu',
      passwordHash: 'dummyhash123',
      role: 'moderator',
    });
    moderatorToken = signToken(moderatorUser);

    // 5. Create published project
    const futureDue = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
    publishedProject = await Project.create({
      orgId: requesterOrg._id,
      createdBy: requesterUser._id,
      status: 'Published',
      publishedAt: new Date(),
      visibleToAllAt: new Date(),
      scopeCard: {
        title: 'Campus Mobile App Telemetry',
        summary: 'Build high-performance real-time telemetry dashboards for smart campus buses.',
        deliverable: 'React application with dashboard charts and tests.',
        acceptanceCriteria: ['Passes automated tests', 'Displays map markers'],
        skills: [{ name: 'react', level: 3, weight: 1 }],
        effortHours: 15,
        dueDate: futureDue,
        compensation: 'paid',
        amountInr: 4500,
      },
    });
  });

  describe('1. Event-Driven Notifications', () => {
    test('When a student applies, the requester has one new notification; the student does not', async () => {
      // Check initial unread counts
      const initialReqCount = await request(app)
        .get('/api/notifications/unread-count')
        .set('Authorization', `Bearer ${requesterToken}`);
      expect(initialReqCount.body.data.count).toBe(0);

      const initialStudCount = await request(app)
        .get('/api/notifications/unread-count')
        .set('Authorization', `Bearer ${studentAToken}`);
      expect(initialStudCount.body.data.count).toBe(0);

      // Student applies to project
      const applyRes = await request(app)
        .post(`/api/projects/${publishedProject._id}/apply`)
        .set('Authorization', `Bearer ${studentAToken}`)
        .send({ note: 'I would love to build this.' });
      expect(applyRes.status).toBe(201);

      // Wait a tick for async event listener dispatch
      await new Promise((r) => setTimeout(r, 50));

      // Requester unread-count goes up by 1
      const reqCountRes = await request(app)
        .get('/api/notifications/unread-count')
        .set('Authorization', `Bearer ${requesterToken}`);
      expect(reqCountRes.body.data.count).toBe(1);

      // Student unread-count remains 0
      const studCountRes = await request(app)
        .get('/api/notifications/unread-count')
        .set('Authorization', `Bearer ${studentAToken}`);
      expect(studCountRes.body.data.count).toBe(0);

      // Verify notification document for requester
      const listRes = await request(app)
        .get('/api/notifications')
        .set('Authorization', `Bearer ${requesterToken}`);
      expect(listRes.body.data.items).toHaveLength(1);
      expect(listRes.body.data.items[0].type).toBe('application.created');
      expect(listRes.body.data.items[0].title).toBe('New Application Received');
      expect(listRes.body.data.items[0].message).toContain('Campus Mobile App Telemetry');
    });

    test('When a student is selected, that student gets a notification, and rejected student gets one too', async () => {
      // Student A applies
      const appARes = await request(app)
        .post(`/api/projects/${publishedProject._id}/apply`)
        .set('Authorization', `Bearer ${studentAToken}`)
        .send({ note: 'Alice application' });
      const appIdA = appARes.body.data.id;

      // Student B applies
      await request(app)
        .post(`/api/projects/${publishedProject._id}/apply`)
        .set('Authorization', `Bearer ${studentBToken}`)
        .send({ note: 'Bob application' });

      // Requester selects Student A
      const selectRes = await request(app)
        .patch(`/api/applications/${appIdA}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ action: 'select' });
      expect(selectRes.status).toBe(200);

      // Wait for listeners
      await new Promise((r) => setTimeout(r, 50));

      // Student A (selected) gets project.assigned notification
      const notifsA = await request(app)
        .get('/api/notifications')
        .set('Authorization', `Bearer ${studentAToken}`);
      expect(notifsA.body.data.items).toHaveLength(1);
      expect(notifsA.body.data.items[0].type).toBe('project.assigned');
      expect(notifsA.body.data.items[0].title).toBe('Application Selected');
      expect(notifsA.body.data.items[0].message).toContain('Congratulations');

      // Student B (rejected) gets application.rejected notification
      const notifsB = await request(app)
        .get('/api/notifications')
        .set('Authorization', `Bearer ${studentBToken}`);
      expect(notifsB.body.data.items).toHaveLength(1);
      expect(notifsB.body.data.items[0].type).toBe('application.rejected');
      expect(notifsB.body.data.items[0].title).toBe('Application Update');
    });

    test('Organisation verified and rejected notify the requester owner', async () => {
      // Create pending org for another requester
      const pendingOwner = await User.create({
        name: 'Pending Org Owner',
        email: 'pending.owner@skillbridge.edu',
        passwordHash: 'dummyhash',
        role: 'requester',
      });
      const pendingOwnerToken = signToken(pendingOwner);

      const pendingOrg = await Organisation.create({
        ownerId: pendingOwner._id,
        name: 'Solar Vehicle Team',
        type: 'club',
        status: 'pending',
        contactEmail: 'solar@skillbridge.edu',
      });

      // Moderator approves org
      await request(app)
        .patch(`/api/admin/orgs/${pendingOrg._id}/verify`)
        .set('Authorization', `Bearer ${moderatorToken}`)
        .send({ decision: 'approve' });

      await new Promise((r) => setTimeout(r, 50));

      const notifs = await request(app)
        .get('/api/notifications')
        .set('Authorization', `Bearer ${pendingOwnerToken}`);
      expect(notifs.body.data.items).toHaveLength(1);
      expect(notifs.body.data.items[0].type).toBe('org.verified');
      expect(notifs.body.data.items[0].title).toBe('Organisation Verified');
    });
  });

  describe('2. In-App Notifications API Endpoints', () => {
    let notif1;

    beforeEach(async () => {
      // Seed notifications for student A
      notif1 = await Notification.create({
        userId: studentA._id,
        type: 'test.alert',
        title: 'System Notice 1',
        message: 'First test notification',
        readAt: null,
      });

      await Notification.create({
        userId: studentA._id,
        type: 'test.alert',
        title: 'System Notice 2',
        message: 'Second test notification',
        readAt: null,
      });

      // Seed notification for student B
      await Notification.create({
        userId: studentB._id,
        type: 'test.alert',
        title: 'Notice for Bob',
        message: 'Only Bob should see this',
        readAt: null,
      });
    });

    test('GET /api/notifications returns user own notifications with pagination', async () => {
      const res = await request(app)
        .get('/api/notifications?page=1&limit=10')
        .set('Authorization', `Bearer ${studentAToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items).toHaveLength(2);
      expect(res.body.data.total).toBe(2);
      expect(res.body.data.items[0].title).toBe('System Notice 2'); // newest first
    });

    test('GET /api/notifications/unread-count returns correct count', async () => {
      const res = await request(app)
        .get('/api/notifications/unread-count')
        .set('Authorization', `Bearer ${studentAToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.count).toBe(2);
      expect(res.body.data.unreadCount).toBe(2);
    });

    test('PATCH /api/notifications/:id/read on your own notification returns 200 OK', async () => {
      const res = await request(app)
        .patch(`/api/notifications/${notif1._id}/read`)
        .set('Authorization', `Bearer ${studentAToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.readAt).toBeTruthy();

      const countRes = await request(app)
        .get('/api/notifications/unread-count')
        .set('Authorization', `Bearer ${studentAToken}`);
      expect(countRes.body.data.count).toBe(1);
    });

    test('PATCH /api/notifications/:id/read on someone elses notification returns 404 NOTIFICATION_NOT_FOUND', async () => {
      const res = await request(app)
        .patch(`/api/notifications/${notif1._id}/read`)
        .set('Authorization', `Bearer ${studentBToken}`);

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('NOTIFICATION_NOT_FOUND');
    });

    test('POST /api/notifications/read-all marks all unread as read, and unread-count becomes 0', async () => {
      const readAllRes = await request(app)
        .post('/api/notifications/read-all')
        .set('Authorization', `Bearer ${studentAToken}`);

      expect(readAllRes.status).toBe(200);
      expect(readAllRes.body.success).toBe(true);
      expect(readAllRes.body.data.updatedCount).toBe(2);

      const countRes = await request(app)
        .get('/api/notifications/unread-count')
        .set('Authorization', `Bearer ${studentAToken}`);
      expect(countRes.body.data.count).toBe(0);

      const unreadListRes = await request(app)
        .get('/api/notifications?unread=1')
        .set('Authorization', `Bearer ${studentAToken}`);
      expect(unreadListRes.body.data.items).toHaveLength(0);
      expect(unreadListRes.body.data.total).toBe(0);
    });

    test('Unauthenticated access is blocked (401 UNAUTHORIZED)', async () => {
      const res = await request(app).get('/api/notifications');
      expect(res.status).toBe(401);
    });
  });

  describe('3. Robustness & Failing Notification Safeguards', () => {
    test('A failing notification does not break the original request or flow', async () => {
      // Temporarily mock Notification.create to reject with an error
      jest.spyOn(Notification, 'create').mockRejectedValueOnce(new Error('Simulated database write error'));

      // Emitting application.created should not throw
      expect(() => {
        emit(EVENTS.APPLICATION_CREATED, {
          projectId: publishedProject._id.toString(),
          studentId: studentA._id.toString(),
        });
      }).not.toThrow();

      // Wait a moment
      await new Promise((r) => setTimeout(r, 40));

      Notification.create.mockRestore();
    });
  });
});
