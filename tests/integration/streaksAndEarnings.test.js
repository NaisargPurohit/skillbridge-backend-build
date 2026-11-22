import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { ActivityDay } from '../../src/models/ActivityDay.js';
import { CoinLedger } from '../../src/models/CoinLedger.js';
import { registerListeners } from '../../src/services/listeners/index.js';
import { signToken } from '../../src/services/authService.js';
import { emit, EVENTS } from '../../src/utils/events.js';
import { setClock, resetClock } from '../../src/utils/time.js';

describe('Integration: Streaks, Activity Logging and Calendar Endpoints', () => {
  let mongoReplSet;
  let app;
  let studentUser;
  let studentToken;

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(mongoReplSet.getUri());

    await User.init();
    await ActivityDay.init();
    await CoinLedger.init();

    app = createApp();
    registerListeners();
  });

  afterAll(async () => {
    resetClock();
    await mongoose.disconnect();
    await mongoReplSet.stop();
  });

  beforeEach(async () => {
    resetClock();
    await User.deleteMany({});
    await ActivityDay.deleteMany({});
    await CoinLedger.deleteMany({});

    studentUser = await User.create({
      name: 'Alice Student',
      email: 'alice@campus.edu',
      passwordHash: 'dummyhash1234567890',
      role: 'student',
      college: 'Campus Tech',
      coinBalance: 0,
    });
    studentToken = signToken(studentUser);
  });

  describe('1. Activity Logging Listeners', () => {
    it('application.created logs active day for student', async () => {
      emit(EVENTS.APPLICATION_CREATED, {
        studentId: studentUser._id.toString(),
        projectId: new mongoose.Types.ObjectId().toString(),
      });

      await new Promise((r) => setTimeout(r, 60));

      const days = await ActivityDay.find({ userId: studentUser._id });
      expect(days).toHaveLength(1);
      expect(days[0].actions).toContain('application.created');
      expect(days[0].count).toBe(1);
    });

    it('submission.created logs active day for student', async () => {
      emit(EVENTS.SUBMISSION_CREATED, {
        studentId: studentUser._id.toString(),
        projectId: new mongoose.Types.ObjectId().toString(),
      });

      await new Promise((r) => setTimeout(r, 60));

      const days = await ActivityDay.find({ userId: studentUser._id });
      expect(days).toHaveLength(1);
      expect(days[0].actions).toContain('submission.created');
    });

    it('feedback.submitted logs active day for reviewer', async () => {
      emit(EVENTS.FEEDBACK_SUBMITTED, {
        fromUserId: studentUser._id.toString(),
        projectId: new mongoose.Types.ObjectId().toString(),
      });

      await new Promise((r) => setTimeout(r, 60));

      const days = await ActivityDay.find({ userId: studentUser._id });
      expect(days).toHaveLength(1);
      expect(days[0].actions).toContain('feedback.submitted');
    });

    it('submission.accepted logs active day for student', async () => {
      emit(EVENTS.SUBMISSION_ACCEPTED, {
        studentId: studentUser._id.toString(),
        projectId: new mongoose.Types.ObjectId().toString(),
      });

      await new Promise((r) => setTimeout(r, 60));

      const days = await ActivityDay.find({ userId: studentUser._id });
      expect(days).toHaveLength(1);
      expect(days[0].actions).toContain('submission.accepted');
    });

    it('profile.completed logs active day for user', async () => {
      emit(EVENTS.PROFILE_COMPLETED, {
        userId: studentUser._id.toString(),
      });

      await new Promise((r) => setTimeout(r, 60));

      const days = await ActivityDay.find({ userId: studentUser._id });
      expect(days).toHaveLength(1);
      expect(days[0].actions).toContain('profile.completed');
    });
  });

  describe('2. GET /api/streak', () => {
    it('returns 401 UNAUTHORIZED when no token is provided', async () => {
      const res = await request(app).get('/api/streak');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('returns current, longest, and activeToday for authenticated user', async () => {
      // Freeze clock to 2026-06-02T12:00:00Z in IST
      setClock({ now: () => new Date('2026-06-02T12:00:00.000Z') });

      // Create activity on May 31, June 01, and June 02
      await ActivityDay.create([
        { userId: studentUser._id, date: '2026-05-31', count: 1, actions: ['test'] },
        { userId: studentUser._id, date: '2026-06-01', count: 2, actions: ['test', 'test'] },
        { userId: studentUser._id, date: '2026-06-02', count: 1, actions: ['test'] },
      ]);

      const res = await request(app)
        .get('/api/streak')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toMatchObject({
        current: 3,
        longest: 3,
        activeToday: true,
      });
    });

    it('same-day repeats count once towards the streak', async () => {
      setClock({ now: () => new Date('2026-06-01T12:00:00.000Z') });

      await ActivityDay.create({
        userId: studentUser._id,
        date: '2026-06-01',
        count: 10,
        actions: new Array(10).fill('test'),
      });

      const res = await request(app)
        .get('/api/streak')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.current).toBe(1);
      expect(res.body.data.longest).toBe(1);
      expect(res.body.data.activeToday).toBe(true);
    });

    it('streak across a month boundary and historical gap reset', async () => {
      // May 28-30: 3 days streak
      // May 31: gap
      // June 01: 1 day streak
      // June 02: today (inactive)
      setClock({ now: () => new Date('2026-06-02T12:00:00.000Z') });

      await ActivityDay.create([
        { userId: studentUser._id, date: '2026-05-28', count: 1 },
        { userId: studentUser._id, date: '2026-05-29', count: 1 },
        { userId: studentUser._id, date: '2026-05-30', count: 1 },
        { userId: studentUser._id, date: '2026-06-01', count: 1 },
      ]);

      const res = await request(app)
        .get('/api/streak')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      // Active up to yesterday (June 01) -> current is 1
      // Longest was May 28-30 -> longest is 3
      // Not active today -> activeToday is false
      expect(res.body.data).toMatchObject({
        current: 1,
        longest: 3,
        activeToday: false,
      });
    });
  });

  describe('3. GET /api/streak/calendar', () => {
    it('returns 401 UNAUTHORIZED when no token is provided', async () => {
      const res = await request(app).get('/api/streak/calendar?month=2026-11');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('returns 400 VALIDATION_ERROR for malformed month query', async () => {
      const res = await request(app)
        .get('/api/streak/calendar?month=2026-13')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('returns complete calendar output shape with month and all days', async () => {
      await ActivityDay.create([
        { userId: studentUser._id, date: '2026-11-01', count: 2, freezeUsed: false },
        { userId: studentUser._id, date: '2026-11-02', count: 0, freezeUsed: true },
      ]);

      const res = await request(app)
        .get('/api/streak/calendar?month=2026-11')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.month).toBe('2026-11');
      expect(Array.isArray(res.body.data.days)).toBe(true);
      expect(res.body.data.days).toHaveLength(30);

      // Day 1
      expect(res.body.data.days[0]).toEqual({
        date: '2026-11-01',
        active: true,
        count: 2,
        freezeUsed: false,
      });

      // Day 2 (freeze used)
      expect(res.body.data.days[1]).toEqual({
        date: '2026-11-02',
        active: true,
        count: 0,
        freezeUsed: true,
      });

      // Day 3 (inactive)
      expect(res.body.data.days[2]).toEqual({
        date: '2026-11-03',
        active: false,
        count: 0,
        freezeUsed: false,
      });
    });

    it('defaults to current month in IST when month query is omitted', async () => {
      setClock({ now: () => new Date('2026-05-10T12:00:00.000Z') });

      const res = await request(app)
        .get('/api/streak/calendar')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.month).toBe('2026-05');
      expect(res.body.data.days).toHaveLength(31);
    });
  });
});
