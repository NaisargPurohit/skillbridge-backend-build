import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Project } from '../../src/models/Project.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { Application } from '../../src/models/Application.js';
import { CoinLedger } from '../../src/models/CoinLedger.js';
import { Notification } from '../../src/models/Notification.js';
import { Submission } from '../../src/models/Submission.js';
import { signToken } from '../../src/services/authService.js';
import { registerListeners } from '../../src/services/listeners/index.js';
import { emit, EVENTS } from '../../src/utils/events.js';
import { registerPaidStakeGuard } from '../../src/services/stakeService.js';

describe('Integration: Paid Task Coin Stake Lifecycle', () => {
  let mongoReplSet;
  let app;
  let testStudent;
  let studentToken;
  let requesterUser;
  let requesterToken;
  let requesterOrg;
  let paidProject;
  let volunteerProject;

  const waitFor = async (predicate, timeoutMs = 2000, intervalMs = 50) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (await predicate()) return true;
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
    return false;
  };

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(mongoReplSet.getUri());

    await User.init();
    await Organisation.init();
    await Project.init();
    await StudentProfile.init();
    await Application.init();
    await CoinLedger.init();
    await Notification.init();
    await Submission.init();

    app = createApp();
    registerListeners();
    registerPaidStakeGuard();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoReplSet.stop();
  });

  beforeEach(async () => {
    await User.deleteMany({});
    await Organisation.deleteMany({});
    await Project.deleteMany({});
    await StudentProfile.deleteMany({});
    await Application.deleteMany({});
    await CoinLedger.deleteMany({});
    await Notification.deleteMany({});
    await Submission.deleteMany({});

    registerPaidStakeGuard();

    requesterUser = await User.create({
      name: 'Requester Stake',
      email: 'requester.stake@test.edu',
      passwordHash: 'dummyhash1234567890',
      role: 'requester',
    });
    requesterToken = signToken(requesterUser);

    requesterOrg = await Organisation.create({
      ownerId: requesterUser._id,
      name: 'Campus Labs',
      type: 'department',
      status: 'verified',
      contactEmail: 'labs@test.edu',
    });

    testStudent = await User.create({
      name: 'Student Stake',
      email: 'student.stake@test.edu',
      passwordHash: 'dummyhash1234567890',
      role: 'student',
      coinBalance: 100,
    });
    studentToken = signToken(testStudent);

    await StudentProfile.create({
      userId: testStudent._id,
      bio: 'Enthusiastic full-stack student developer with campus experience.',
      skills: [{ name: 'react', level: 3 }],
      weeklyHours: 10,
      links: [{ label: 'GitHub', url: 'https://github.com/stake-student' }],
    });

    const futureDue = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    paidProject = await Project.create({
      orgId: requesterOrg._id,
      createdBy: requesterUser._id,
      status: 'Published',
      publishedAt: new Date(),
      visibleToAllAt: new Date(),
      scopeCard: {
        title: 'Paid Web Development Task',
        summary: 'Build responsive web pages for campus department.',
        deliverable: 'Github repository with code.',
        acceptanceCriteria: ['Valid code'],
        skills: [{ name: 'react', level: 3, weight: 1 }],
        effortHours: 15,
        dueDate: futureDue,
        compensation: 'paid',
        amountInr: 3000,
        revisionLimit: 2,
      },
    });

    volunteerProject = await Project.create({
      orgId: requesterOrg._id,
      createdBy: requesterUser._id,
      status: 'Published',
      publishedAt: new Date(),
      visibleToAllAt: new Date(),
      scopeCard: {
        title: 'Volunteer Campus Cleanup Task',
        summary: 'Help clean up the campus grounds.',
        deliverable: 'Participation log.',
        acceptanceCriteria: ['Active participation'],
        skills: [{ name: 'react', level: 1, weight: 1 }],
        effortHours: 5,
        dueDate: futureDue,
        compensation: 'volunteer',
        revisionLimit: 1,
      },
    });
  });

  describe('1. Applying and Coin Hold Integrity', () => {
    it('applying holds exactly 30 coins and sets application.stakeCoins', async () => {
      const res = await request(app)
        .post(`/api/projects/${paidProject._id}/apply`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ note: 'I have strong react experience.' });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.stakeCoins).toBe(30);

      const studentInDb = await User.findById(testStudent._id);
      expect(studentInDb.coinBalance).toBe(70);

      const holdEntry = await CoinLedger.findOne({
        userId: testStudent._id,
        type: 'hold',
        reason: 'paid_stake',
      });
      expect(holdEntry).toBeTruthy();
      expect(holdEntry.delta).toBe(-30);
      expect(holdEntry.refId).toBe(res.body.data.id);
    });

    it('applying to volunteer task does not hold coins', async () => {
      const res = await request(app)
        .post(`/api/projects/${volunteerProject._id}/apply`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ note: 'Happy to volunteer.' });

      expect(res.status).toBe(201);
      expect(res.body.data.stakeCoins).toBe(0);

      const studentInDb = await User.findById(testStudent._id);
      expect(studentInDb.coinBalance).toBe(100);

      const holdCount = await CoinLedger.countDocuments({
        userId: testStudent._id,
        type: 'hold',
      });
      expect(holdCount).toBe(0);
    });

    it('insufficient coins creates nothing (responds 409 INSUFFICIENT_COINS)', async () => {
      await User.findByIdAndUpdate(testStudent._id, { coinBalance: 20 });

      const res = await request(app)
        .post(`/api/projects/${paidProject._id}/apply`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ note: 'Applying with insufficient coins' });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('INSUFFICIENT_COINS');

      const studentInDb = await User.findById(testStudent._id);
      expect(studentInDb.coinBalance).toBe(20);

      const appCount = await Application.countDocuments({
        projectId: paidProject._id,
        studentId: testStudent._id,
      });
      expect(appCount).toBe(0);
    });

    it('parallel applications cannot overspend the balance', async () => {
      await User.findByIdAndUpdate(testStudent._id, { coinBalance: 40 });

      const paidProject2 = await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        publishedAt: new Date(),
        visibleToAllAt: new Date(),
        scopeCard: {
          title: 'Second Paid Task',
          summary: 'Another paid task.',
          deliverable: 'Design assets.',
          acceptanceCriteria: ['Good quality'],
          skills: [{ name: 'react', level: 3, weight: 1 }],
          effortHours: 10,
          dueDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
          compensation: 'paid',
          amountInr: 2000,
          revisionLimit: 2,
        },
      });

      const [res1, res2] = await Promise.all([
        request(app)
          .post(`/api/projects/${paidProject._id}/apply`)
          .set('Authorization', `Bearer ${studentToken}`)
          .send({ note: 'Concurrent apply 1' }),
        request(app)
          .post(`/api/projects/${paidProject2._id}/apply`)
          .set('Authorization', `Bearer ${studentToken}`)
          .send({ note: 'Concurrent apply 2' }),
      ]);

      const statuses = [res1.status, res2.status];
      expect(statuses).toContain(201);
      expect(statuses).toContain(409);

      const studentInDb = await User.findById(testStudent._id);
      expect(studentInDb.coinBalance).toBe(10);
    });
  });

  describe('2. Stake Release Scenarios', () => {
    it('releases hold on application withdrawal and notifies student', async () => {
      const applyRes = await request(app)
        .post(`/api/projects/${paidProject._id}/apply`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ note: 'Will withdraw this' });

      const appId = applyRes.body.data.id;
      expect((await User.findById(testStudent._id)).coinBalance).toBe(70);

      const withdrawRes = await request(app)
        .delete(`/api/applications/${appId}`)
        .set('Authorization', `Bearer ${studentToken}`);

      expect(withdrawRes.status).toBe(200);

      // Wait for async release listener and notification
      const released = await waitFor(async () => {
        const u = await User.findById(testStudent._id);
        const notif = await Notification.findOne({
          userId: testStudent._id,
          type: 'stake.released',
        });
        return u?.coinBalance === 100 && notif !== null;
      });
      expect(released).toBe(true);

      const releaseEntry = await CoinLedger.findOne({
        userId: testStudent._id,
        type: 'release',
        refId: appId,
      });
      expect(releaseEntry).toBeTruthy();
      expect(releaseEntry.delta).toBe(30);

      const notif = await Notification.findOne({
        userId: testStudent._id,
        type: 'stake.released',
      });
      expect(notif).toBeTruthy();
      expect(notif.title).toContain('Stake Released');
    });

    it('releases hold on application rejection and notifies student', async () => {
      const applyRes = await request(app)
        .post(`/api/projects/${paidProject._id}/apply`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ note: 'Will be rejected' });

      const appId = applyRes.body.data.id;
      expect((await User.findById(testStudent._id)).coinBalance).toBe(70);

      const rejectRes = await request(app)
        .patch(`/api/applications/${appId}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ action: 'reject' });

      expect(rejectRes.status).toBe(200);

      const released = await waitFor(async () => {
        const u = await User.findById(testStudent._id);
        return u.coinBalance === 100;
      });
      expect(released).toBe(true);

      const releaseEntry = await CoinLedger.findOne({
        userId: testStudent._id,
        type: 'release',
        refId: appId,
      });
      expect(releaseEntry).toBeTruthy();
      expect(releaseEntry.delta).toBe(30);
    });

    it('releases hold on submission acceptance', async () => {
      const applyRes = await request(app)
        .post(`/api/projects/${paidProject._id}/apply`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ note: 'Will complete' });
      const appId = applyRes.body.data.id;

      // Requester selects student
      const selectRes = await request(app)
        .patch(`/api/applications/${appId}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ action: 'select' });
      expect(selectRes.status).toBe(200);

      // Student submits work
      const submitRes = await request(app)
        .post(`/api/projects/${paidProject._id}/submit`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          links: [{ label: 'GitHub', url: 'https://github.com/student/completed-project' }],
          note: 'Work ready for review',
        });
      expect(submitRes.status).toBe(201);
      const submissionId = submitRes.body.data.id;

      // Requester accepts work
      const reviewRes = await request(app)
        .patch(`/api/submissions/${submissionId}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ action: 'accept' });
      expect(reviewRes.status).toBe(200);

      const released = await waitFor(async () => {
        const entry = await CoinLedger.findOne({
          userId: testStudent._id,
          type: 'release',
          refId: appId,
        });
        return entry !== null;
      });
      expect(released).toBe(true);

      const releaseEntry = await CoinLedger.findOne({
        userId: testStudent._id,
        type: 'release',
        refId: appId,
      });
      expect(releaseEntry).toBeTruthy();
      expect(releaseEntry.delta).toBe(30);
    });

    it('no double release even if events repeat', async () => {
      const applyRes = await request(app)
        .post(`/api/projects/${paidProject._id}/apply`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ note: 'Test repeat events' });
      const appId = applyRes.body.data.id;

      emit(EVENTS.APPLICATION_REJECTED, {
        applicationId: appId,
        projectId: paidProject._id.toString(),
        studentId: testStudent._id.toString(),
      });
      emit(EVENTS.APPLICATION_REJECTED, {
        applicationId: appId,
        projectId: paidProject._id.toString(),
        studentId: testStudent._id.toString(),
      });

      await waitFor(async () => {
        const u = await User.findById(testStudent._id);
        return u.coinBalance === 100;
      });

      const releaseCount = await CoinLedger.countDocuments({
        userId: testStudent._id,
        type: 'release',
        refId: appId,
      });
      expect(releaseCount).toBe(1);

      const studentInDb = await User.findById(testStudent._id);
      expect(studentInDb.coinBalance).toBe(100);
    });
  });

  describe('3. Stake Forfeit on Ghosting', () => {
    it('forfeits stake on assignment.ghosted without refunding coins', async () => {
      const applyRes = await request(app)
        .post(`/api/projects/${paidProject._id}/apply`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ note: 'Will be ghosted' });
      const appId = applyRes.body.data.id;

      await request(app)
        .patch(`/api/applications/${appId}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ action: 'select' });

      emit(EVENTS.ASSIGNMENT_GHOSTED, {
        projectId: paidProject._id.toString(),
        studentId: testStudent._id.toString(),
        projectTitle: paidProject.scopeCard.title,
      });

      const forfeited = await waitFor(async () => {
        const entry = await CoinLedger.findOne({
          userId: testStudent._id,
          type: 'forfeit',
          refId: appId,
        });
        return entry !== null;
      });
      expect(forfeited).toBe(true);

      const studentInDb = await User.findById(testStudent._id);
      expect(studentInDb.coinBalance).toBe(70);

      const forfeitEntry = await CoinLedger.findOne({
        userId: testStudent._id,
        type: 'forfeit',
        refId: appId,
      });
      expect(forfeitEntry).toBeTruthy();
      expect(forfeitEntry.delta).toBe(0);

      const notif = await Notification.findOne({
        userId: testStudent._id,
        type: 'stake.forfeited',
      });
      expect(notif).toBeTruthy();
      expect(notif.title).toContain('Stake Forfeited');
    });
  });

  describe('4. Selection Withdrawal Block', () => {
    it('after selection a student cannot withdraw from a paid task (409 WITHDRAW_BLOCKED)', async () => {
      const applyRes = await request(app)
        .post(`/api/projects/${paidProject._id}/apply`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ note: 'Select then try withdraw' });
      const appId = applyRes.body.data.id;

      await request(app)
        .patch(`/api/applications/${appId}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ action: 'select' });

      const res = await request(app)
        .delete(`/api/applications/${appId}`)
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('WITHDRAW_BLOCKED');
      expect(res.body.error.message).toContain('Cannot withdraw from a paid task after selection');
    });
  });

  describe('5. GET /api/stakes/me', () => {
    it('returns student active, released, and forfeited stakes with summary', async () => {
      const applyRes = await request(app)
        .post(`/api/projects/${paidProject._id}/apply`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ note: 'Active stake' });

      const res = await request(app)
        .get('/api/stakes/me')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const { data } = res.body;
      expect(data.active).toHaveLength(1);
      expect(data.active[0]).toMatchObject({
        applicationId: applyRes.body.data.id,
        amount: 30,
        status: 'active',
      });
      expect(data.released).toHaveLength(0);
      expect(data.forfeited).toHaveLength(0);
      expect(data.totalHeld).toBe(30);
    });
  });
});
