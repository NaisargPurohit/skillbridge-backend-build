import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Project } from '../../src/models/Project.js';
import { Feedback } from '../../src/models/Feedback.js';
import { CoinLedger } from '../../src/models/CoinLedger.js';
import { ActivityDay } from '../../src/models/ActivityDay.js';
import { signToken } from '../../src/services/authService.js';
import { registerListeners } from '../../src/services/listeners/index.js';
import { clearAnalyticsCache } from '../../src/services/analyticsService.js';
import { emit, EVENTS } from '../../src/utils/events.js';
import { setClock, resetClock } from '../../src/utils/time.js';

describe('Integration: Premium Personal Analytics (Prompt 31)', () => {
  let mongoServer;
  let app;

  let premiumStudent;
  let premiumToken;
  let freeStudent;
  let freeToken;
  let otherStudent;
  let requester;
  let requesterToken;
  let testOrg;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());

    await User.init();
    await StudentProfile.init();
    await Organisation.init();
    await Project.init();
    await Feedback.init();
    await CoinLedger.init();
    await ActivityDay.init();

    registerListeners();
    app = createApp();
  });

  afterAll(async () => {
    resetClock();
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    resetClock();
    clearAnalyticsCache();

    await User.deleteMany({});
    await StudentProfile.deleteMany({});
    await Organisation.deleteMany({});
    await Project.deleteMany({});
    await Feedback.deleteMany({});
    await CoinLedger.deleteMany({});
    await ActivityDay.deleteMany({});

    // Fix time to 2026-05-15 12:00:00 IST
    const fixedNow = new Date('2026-05-15T06:30:00.000Z'); // 12:00 IST
    setClock({ now: () => fixedNow });

    // Premium student (pass valid until June 2026)
    premiumStudent = await User.create({
      name: 'Premium Student',
      email: 'premium@test.edu',
      passwordHash: 'hashed_password_123',
      role: 'student',
      status: 'active',
      premiumUntil: new Date('2026-06-30T23:59:59.000Z'),
    });
    await StudentProfile.create({
      userId: premiumStudent._id,
      college: 'IIT Delhi',
      degree: 'B.Tech',
      graduationYear: 2027,
      skills: [{ name: 'node-js', level: 3, weight: 1 }],
    });
    premiumToken = signToken(premiumStudent);

    // Free student (no premium pass)
    freeStudent = await User.create({
      name: 'Free Student',
      email: 'free@test.edu',
      passwordHash: 'hashed_password_123',
      role: 'student',
      status: 'active',
      premiumUntil: null,
    });
    await StudentProfile.create({
      userId: freeStudent._id,
      college: 'BITS Pilani',
      degree: 'B.Tech',
      graduationYear: 2027,
      skills: [{ name: 'react', level: 3, weight: 1 }],
    });
    freeToken = signToken(freeStudent);

    // Other student (to verify isolation)
    otherStudent = await User.create({
      name: 'Other Student',
      email: 'other@test.edu',
      passwordHash: 'hashed_password_123',
      role: 'student',
      status: 'active',
      premiumUntil: new Date('2026-06-30T23:59:59.000Z'),
    });

    // Requester and org
    requester = await User.create({
      name: 'Project Requester',
      email: 'requester@test.org',
      passwordHash: 'hashed_password_123',
      role: 'requester',
      status: 'active',
    });
    requesterToken = signToken(requester);

    testOrg = await Organisation.create({
      name: 'Green Earth Foundation',
      ownerId: requester._id,
      type: 'department',
      contactEmail: 'contact@green.org',
      status: 'verified',
    });
  });

  describe('Gating and Validation', () => {
    it('returns 401 UNAUTHORIZED for unauthenticated access', async () => {
      const res = await request(app).get('/api/insights/analytics');
      expect(res.status).toBe(401);
      expect(res.body.error?.code).toBe('UNAUTHORIZED');
    });

    it('returns 403 FORBIDDEN for non-student roles', async () => {
      const res = await request(app)
        .get('/api/insights/analytics')
        .set('Authorization', `Bearer ${requesterToken}`);
      expect(res.status).toBe(403);
    });

    it('returns 403 PREMIUM_REQUIRED for free student', async () => {
      const res = await request(app)
        .get('/api/insights/analytics')
        .set('Authorization', `Bearer ${freeToken}`);
      expect(res.status).toBe(403);
      expect(res.body.error?.code).toBe('PREMIUM_REQUIRED');
    });

    it('rejects invalid months parameter (e.g. months=15)', async () => {
      const res = await request(app)
        .get('/api/insights/analytics?months=15')
        .set('Authorization', `Bearer ${premiumToken}`);
      expect(res.status).toBe(400);
      expect(res.body.error?.code).toBe('VALIDATION_ERROR');
    });

    it('returns 200 OK for premium student with default months=6', async () => {
      const res = await request(app)
        .get('/api/insights/analytics')
        .set('Authorization', `Bearer ${premiumToken}`);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.monthlyBuckets).toHaveLength(6);
    });
  });

  describe('Continuous Monthly Buckets and Empty Months', () => {
    it('fills empty months with zeros and labels estimated hours', async () => {
      const res = await request(app)
        .get('/api/insights/analytics?months=6')
        .set('Authorization', `Bearer ${premiumToken}`);

      expect(res.status).toBe(200);
      const data = res.body.data;
      expect(data.monthlyBuckets).toHaveLength(6);
      expect(data.hoursBasis).toBe('estimated_from_scope_cards');

      // Given clock at 2026-05-15, 6 months are 2025-12 to 2026-05
      const expectedMonths = ['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05'];
      expect(data.monthlyBuckets.map((b) => b.month)).toEqual(expectedMonths);

      for (const bucket of data.monthlyBuckets) {
        expect(bucket.tasksCompleted).toBe(0);
        expect(bucket.estimatedHours).toBe(0);
        expect(bucket.averageRatingReceived).toBe(0);
        expect(bucket.coinsEarned).toBe(0);
        expect(bucket.coinsSpent).toBe(0);
        expect(bucket.activeDaysPerMonth).toBe(0);
      }

      // Summary cards empty
      expect(data.summaryCards).toEqual({
        totalTasks: 0,
        totalHours: 0,
        averageRating: 0,
        currentStreak: 0,
      });

      // SDG split has all 17 keys with 0
      for (let i = 1; i <= 17; i++) {
        expect(data.sdgSplit[i]).toBe(0);
      }
    });
  });

  describe('Aggregation Maths on Seeded History', () => {
    it('accurately aggregates tasks, hours, ratings, ledger, and active days', async () => {
      // 1. Seed completed project in 2026-04 (10 hours, SDG 7 and 13)
      await Project.create({
        orgId: testOrg._id,
        createdBy: requester._id,
        status: 'Accepted',
        assignedTo: premiumStudent._id,
        acceptedAt: new Date('2026-04-10T10:00:00.000Z'),
        scopeCard: {
          title: 'Solar Energy Audit',
          effortHours: 10,
          sdgTags: [7, 13],
          compensation: 'volunteer',
        },
      });

      // 2. Seed completed project in 2026-05 (15 hours, SDG 7 and 4)
      await Project.create({
        orgId: testOrg._id,
        createdBy: requester._id,
        status: 'Closed',
        assignedTo: premiumStudent._id,
        acceptedAt: new Date('2026-05-02T10:00:00.000Z'),
        scopeCard: {
          title: 'Clean Energy Workshop',
          effortHours: 15,
          sdgTags: [7, 4],
          compensation: 'volunteer',
        },
      });

      // 3. Seed feedbacks received by premium student
      // In 2026-04: overall 5
      await Feedback.create({
        projectId: new mongoose.Types.ObjectId(),
        fromUserId: requester._id,
        toUserId: premiumStudent._id,
        fromRole: 'requester',
        overall: 5,
        ratings: { quality: 5 },
        revealAt: new Date('2026-04-11T00:00:00.000Z'),
        revealedAt: new Date('2026-04-11T10:00:00.000Z'),
      });

      // In 2026-05: two feedbacks, ratings 4 and 5 -> avg 4.5
      await Feedback.create({
        projectId: new mongoose.Types.ObjectId(),
        fromUserId: requester._id,
        toUserId: premiumStudent._id,
        fromRole: 'requester',
        overall: 4,
        ratings: { quality: 4 },
        revealAt: new Date('2026-05-03T00:00:00.000Z'),
        revealedAt: new Date('2026-05-03T10:00:00.000Z'),
      });
      await Feedback.create({
        projectId: new mongoose.Types.ObjectId(),
        fromUserId: requester._id,
        toUserId: premiumStudent._id,
        fromRole: 'requester',
        overall: 5,
        ratings: { quality: 5 },
        revealAt: new Date('2026-05-04T00:00:00.000Z'),
        revealedAt: new Date('2026-05-04T10:00:00.000Z'),
      });

      // 4. Seed CoinLedger entries
      // 2026-04: earn 50, spend 10
      await CoinLedger.create({
        userId: premiumStudent._id,
        delta: 50,
        type: 'earn',
        reason: 'task_accepted',
        refId: 'proj-1',
        balanceAfter: 50,
        createdAt: new Date('2026-04-10T12:00:00.000Z'),
      });
      await CoinLedger.create({
        userId: premiumStudent._id,
        delta: -10,
        type: 'spend',
        reason: 'app_boost',
        refId: 'app-1',
        balanceAfter: 40,
        createdAt: new Date('2026-04-15T12:00:00.000Z'),
      });

      // 2026-05: earn 20
      await CoinLedger.create({
        userId: premiumStudent._id,
        delta: 20,
        type: 'earn',
        reason: 'task_accepted',
        refId: 'proj-2',
        balanceAfter: 60,
        createdAt: new Date('2026-05-05T12:00:00.000Z'),
      });

      // 5. Seed ActivityDay records
      // 2026-04: 2 active days
      await ActivityDay.create({
        userId: premiumStudent._id,
        date: '2026-04-10',
        count: 3,
      });
      await ActivityDay.create({
        userId: premiumStudent._id,
        date: '2026-04-11',
        count: 1,
      });
      // 2026-05: 3 active days (13th, 14th, 15th - consecutive streak of 3)
      await ActivityDay.create({
        userId: premiumStudent._id,
        date: '2026-05-13',
        count: 1,
      });
      await ActivityDay.create({
        userId: premiumStudent._id,
        date: '2026-05-14',
        count: 2,
      });
      await ActivityDay.create({
        userId: premiumStudent._id,
        date: '2026-05-15',
        count: 1,
      });

      const res = await request(app)
        .get('/api/insights/analytics?months=6')
        .set('Authorization', `Bearer ${premiumToken}`);

      expect(res.status).toBe(200);
      const data = res.body.data;

      const aprilBucket = data.monthlyBuckets.find((b) => b.month === '2026-04');
      expect(aprilBucket).toBeDefined();
      expect(aprilBucket.tasksCompleted).toBe(1);
      expect(aprilBucket.estimatedHours).toBe(10);
      expect(aprilBucket.averageRatingReceived).toBe(5);
      expect(aprilBucket.coinsEarned).toBe(50);
      expect(aprilBucket.coinsSpent).toBe(10);
      expect(aprilBucket.activeDaysPerMonth).toBe(2);

      const mayBucket = data.monthlyBuckets.find((b) => b.month === '2026-05');
      expect(mayBucket).toBeDefined();
      expect(mayBucket.tasksCompleted).toBe(1);
      expect(mayBucket.estimatedHours).toBe(15);
      expect(mayBucket.averageRatingReceived).toBe(4.5);
      expect(mayBucket.coinsEarned).toBe(20);
      expect(mayBucket.coinsSpent).toBe(0);
      expect(mayBucket.activeDaysPerMonth).toBe(3);

      // SDG Split
      expect(data.sdgSplit[7]).toBe(2); // SDG 7 tagged in both tasks
      expect(data.sdgSplit[13]).toBe(1);
      expect(data.sdgSplit[4]).toBe(1);
      expect(data.sdgSplit[1]).toBe(0);

      // Summary Cards
      expect(data.summaryCards.totalTasks).toBe(2);
      expect(data.summaryCards.totalHours).toBe(25);
      // Overall average rating: (5 + 4 + 5) / 3 = 4.67
      expect(data.summaryCards.averageRating).toBe(4.67);
      expect(data.summaryCards.currentStreak).toBe(3);
    });

    it('enforces own data only (never includes other users data)', async () => {
      // Seed task for other student
      await Project.create({
        orgId: testOrg._id,
        createdBy: requester._id,
        status: 'Accepted',
        assignedTo: otherStudent._id,
        acceptedAt: new Date('2026-05-10T10:00:00.000Z'),
        scopeCard: {
          title: 'Other Task',
          effortHours: 35,
          sdgTags: [1],
          compensation: 'volunteer',
        },
      });

      const res = await request(app)
        .get('/api/insights/analytics?months=6')
        .set('Authorization', `Bearer ${premiumToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.summaryCards.totalTasks).toBe(0);
      expect(res.body.data.summaryCards.totalHours).toBe(0);
      expect(res.body.data.sdgSplit[1]).toBe(0);
    });
  });

  describe('Timezone Boundaries (Asia/Kolkata)', () => {
    it('properly attributes a task accepted at 23:30 IST to that IST month', async () => {
      // 2026-04-30 23:30:00 IST is 2026-04-30 18:00:00 UTC
      const lateNightAprilTask = new Date('2026-04-30T18:00:00.000Z');

      await Project.create({
        orgId: testOrg._id,
        createdBy: requester._id,
        status: 'Accepted',
        assignedTo: premiumStudent._id,
        acceptedAt: lateNightAprilTask,
        scopeCard: {
          title: 'Late Night April Project',
          effortHours: 8,
          compensation: 'volunteer',
        },
      });

      // Another task at 2026-05-01 00:30:00 IST is 2026-04-30 19:00:00 UTC
      // In UTC, this is still April 30! But in IST, it belongs to May.
      const earlyMorningMayTask = new Date('2026-04-30T19:00:00.000Z');

      await Project.create({
        orgId: testOrg._id,
        createdBy: requester._id,
        status: 'Accepted',
        assignedTo: premiumStudent._id,
        acceptedAt: earlyMorningMayTask,
        scopeCard: {
          title: 'Early Morning May Project',
          effortHours: 12,
          compensation: 'volunteer',
        },
      });

      const res = await request(app)
        .get('/api/insights/analytics?months=6')
        .set('Authorization', `Bearer ${premiumToken}`);

      expect(res.status).toBe(200);
      const data = res.body.data;

      const aprilBucket = data.monthlyBuckets.find((b) => b.month === '2026-04');
      const mayBucket = data.monthlyBuckets.find((b) => b.month === '2026-05');

      expect(aprilBucket.tasksCompleted).toBe(1);
      expect(aprilBucket.estimatedHours).toBe(8);

      expect(mayBucket.tasksCompleted).toBe(1);
      expect(mayBucket.estimatedHours).toBe(12);
    });
  });

  describe('Cache and Invalidation', () => {
    it('caches response in memory and invalidates on submission.accepted and feedback.revealed', async () => {
      // 1. Initial request -> totalTasks is 0
      const res1 = await request(app)
        .get('/api/insights/analytics?months=6')
        .set('Authorization', `Bearer ${premiumToken}`);
      expect(res1.status).toBe(200);
      expect(res1.body.data.summaryCards.totalTasks).toBe(0);

      // 2. Add a project directly to DB behind the cache
      await Project.create({
        orgId: testOrg._id,
        createdBy: requester._id,
        status: 'Accepted',
        assignedTo: premiumStudent._id,
        acceptedAt: new Date('2026-05-10T10:00:00.000Z'),
        scopeCard: {
          title: 'Directly Inserted Project',
          effortHours: 10,
          compensation: 'volunteer',
        },
      });

      // 3. Second request within 5 mins returns cached data (still 0)
      const res2 = await request(app)
        .get('/api/insights/analytics?months=6')
        .set('Authorization', `Bearer ${premiumToken}`);
      expect(res2.status).toBe(200);
      expect(res2.body.data.summaryCards.totalTasks).toBe(0);

      // 4. Emit submission.accepted event for this student
      emit(EVENTS.SUBMISSION_ACCEPTED, {
        studentId: premiumStudent._id.toString(),
        projectId: new mongoose.Types.ObjectId().toString(),
      });

      // 5. Third request reflects new data (totalTasks is 1)
      const res3 = await request(app)
        .get('/api/insights/analytics?months=6')
        .set('Authorization', `Bearer ${premiumToken}`);
      expect(res3.status).toBe(200);
      expect(res3.body.data.summaryCards.totalTasks).toBe(1);

      // 6. Test feedback.revealed cache invalidation
      // Cache is now warm with totalTasks=1, averageRating=0
      await Feedback.create({
        projectId: new mongoose.Types.ObjectId(),
        fromUserId: requester._id,
        toUserId: premiumStudent._id,
        fromRole: 'requester',
        overall: 5,
        ratings: { quality: 5 },
        revealAt: new Date('2026-05-11T00:00:00.000Z'),
        revealedAt: new Date('2026-05-11T10:00:00.000Z'),
      });

      // Cached request still returns rating 0
      const res4 = await request(app)
        .get('/api/insights/analytics?months=6')
        .set('Authorization', `Bearer ${premiumToken}`);
      expect(res4.body.data.summaryCards.averageRating).toBe(0);

      // Emit feedback.revealed event
      emit(EVENTS.FEEDBACK_REVEALED, {
        studentId: premiumStudent._id.toString(),
        projectId: new mongoose.Types.ObjectId().toString(),
      });

      // Next request sees averageRating = 5
      const res5 = await request(app)
        .get('/api/insights/analytics?months=6')
        .set('Authorization', `Bearer ${premiumToken}`);
      expect(res5.body.data.summaryCards.averageRating).toBe(5);
    });
  });
});
