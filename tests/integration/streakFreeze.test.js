import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { ActivityDay } from '../../src/models/ActivityDay.js';
import { CoinLedger } from '../../src/models/CoinLedger.js';
import { signToken } from '../../src/services/authService.js';
import * as activityService from '../../src/services/activityService.js';
import { setClock, resetClock } from '../../src/utils/time.js';

describe('Integration: Streak Freeze & Milestone Coins (Prompt 29)', () => {
  let mongoReplSet;
  let app;

  let freeUser;
  let freeUserToken;

  let premiumUser;
  let premiumUserToken;

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(mongoReplSet.getUri());

    await User.init();
    await ActivityDay.init();
    await CoinLedger.init();

    app = createApp();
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

    freeUser = await User.create({
      name: 'Free Student',
      email: 'free@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
      coinBalance: 0,
    });
    freeUserToken = signToken(freeUser);

    premiumUser = await User.create({
      name: 'Premium Student',
      email: 'premium@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
      coinBalance: 0,
      premiumUntil: new Date('2026-12-31T23:59:59.000Z'),
    });
    premiumUserToken = signToken(premiumUser);
  });

  describe('1. Freeze Rules (no premium, too early, too many, eligible)', () => {
    it('rejects free user with 403 PREMIUM_REQUIRED', async () => {
      setClock({ now: () => new Date('2026-11-10T12:00:00.000Z') });

      const res = await request(app)
        .post('/api/streak/freeze')
        .set('Authorization', `Bearer ${freeUserToken}`)
        .send({ date: '2026-11-09' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('PREMIUM_REQUIRED');
      expect(res.body.error.details.feature).toBe('streak_freeze');
    });

    it('rejects freeze when streak before missed day is too early (< 3)', async () => {
      // Clock is 2026-11-03. Yesterday is 2026-11-02.
      // Prior active days: only 2026-11-01 (streak before is 1 < 3)
      setClock({ now: () => new Date('2026-11-03T12:00:00.000Z') });

      await ActivityDay.create({
        userId: premiumUser._id,
        date: '2026-11-01',
        count: 1,
      });

      const res = await request(app)
        .post('/api/streak/freeze')
        .set('Authorization', `Bearer ${premiumUserToken}`)
        .send({ date: '2026-11-02' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('STREAK_TOO_SHORT');
    });

    it('freezes missed day when eligible (streak >= 3 before missed day)', async () => {
      // Clock is 2026-11-05.
      // Active: 2026-11-01, 2026-11-02, 2026-11-03 (streak before is 3)
      // Missed: 2026-11-04 (yesterday)
      setClock({ now: () => new Date('2026-11-05T12:00:00.000Z') });

      await ActivityDay.create([
        { userId: premiumUser._id, date: '2026-11-01', count: 1 },
        { userId: premiumUser._id, date: '2026-11-02', count: 1 },
        { userId: premiumUser._id, date: '2026-11-03', count: 1 },
      ]);

      const res = await request(app)
        .post('/api/streak/freeze')
        .set('Authorization', `Bearer ${premiumUserToken}`)
        .send({ date: '2026-11-04' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.frozenDate).toBe('2026-11-04');
      expect(res.body.data.freezeUsed).toBe(true);

      const dayDoc = await ActivityDay.findOne({
        userId: premiumUser._id,
        date: '2026-11-04',
      }).lean();

      expect(dayDoc).toBeDefined();
      expect(dayDoc.freezeUsed).toBe(true);
      expect(dayDoc.count).toBe(0); // A freeze never creates fake activity counts!
    });

    it('rejects a second freeze in the same IST calendar month with 409 FREEZE_LIMIT', async () => {
      // Clock is 2026-11-15.
      // Already has a freeze on 2026-11-04
      setClock({ now: () => new Date('2026-11-15T12:00:00.000Z') });

      await ActivityDay.create([
        { userId: premiumUser._id, date: '2026-11-04', count: 0, freezeUsed: true },
        { userId: premiumUser._id, date: '2026-11-11', count: 1 },
        { userId: premiumUser._id, date: '2026-11-12', count: 1 },
        { userId: premiumUser._id, date: '2026-11-13', count: 1 },
      ]);

      const res = await request(app)
        .post('/api/streak/freeze')
        .set('Authorization', `Bearer ${premiumUserToken}`)
        .send({ date: '2026-11-14' });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('FREEZE_LIMIT');
    });

    it('rejects freeze on day that already has activity', async () => {
      setClock({ now: () => new Date('2026-11-05T12:00:00.000Z') });

      await ActivityDay.create([
        { userId: premiumUser._id, date: '2026-11-01', count: 1 },
        { userId: premiumUser._id, date: '2026-11-02', count: 1 },
        { userId: premiumUser._id, date: '2026-11-03', count: 1 },
        { userId: premiumUser._id, date: '2026-11-04', count: 2 },
      ]);

      const res = await request(app)
        .post('/api/streak/freeze')
        .set('Authorization', `Bearer ${premiumUserToken}`)
        .send({ date: '2026-11-04' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('DAY_HAS_ACTIVITY');
    });
  });

  describe('2. Streak Continuity Through a Frozen Day', () => {
    it('maintains streak continuity across a frozen day', async () => {
      // Days 1, 2, 3 active
      // Day 4 missed, frozen
      // Day 5 active
      setClock({ now: () => new Date('2026-11-05T12:00:00.000Z') });

      await ActivityDay.create([
        { userId: premiumUser._id, date: '2026-11-01', count: 1 },
        { userId: premiumUser._id, date: '2026-11-02', count: 1 },
        { userId: premiumUser._id, date: '2026-11-03', count: 1 },
        { userId: premiumUser._id, date: '2026-11-04', count: 0, freezeUsed: true },
        { userId: premiumUser._id, date: '2026-11-05', count: 1 },
      ]);

      const res = await request(app)
        .get('/api/streak')
        .set('Authorization', `Bearer ${premiumUserToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.current).toBe(5);
      expect(res.body.data.longest).toBe(5);
      expect(res.body.data.activeToday).toBe(true);
    });
  });

  describe('3. Milestone Coins (7-day and 30-day streak)', () => {
    it('awards 10 coins on extending streak to 7 days, once per streak', async () => {
      // Log activities from 2026-11-01 to 2026-11-06 (6 days)
      for (let day = 1; day <= 6; day++) {
        const dateStr = `2026-11-${String(day).padStart(2, '0')}`;
        setClock({ now: () => new Date(`${dateStr}T10:00:00.000Z`) });
        await activityService.log(freeUser._id, 'test_action', new Date(`${dateStr}T10:00:00.000Z`));
      }

      // Assert no milestone yet
      let ledgerEntries = await CoinLedger.find({ userId: freeUser._id, reason: 'streak_7' });
      expect(ledgerEntries).toHaveLength(0);

      // On day 7: extend streak to exactly 7 days
      setClock({ now: () => new Date('2026-11-07T10:00:00.000Z') });
      await activityService.log(freeUser._id, 'day_7_action', new Date('2026-11-07T10:00:00.000Z'));

      ledgerEntries = await CoinLedger.find({ userId: freeUser._id, reason: 'streak_7' });
      expect(ledgerEntries).toHaveLength(1);
      expect(ledgerEntries[0].delta).toBe(10);
      expect(ledgerEntries[0].refId).toBe('2026-11-01'); // Streak start date
      expect(ledgerEntries[0].meta.capped).toBe(false);

      const userAfter = await User.findById(freeUser._id);
      expect(userAfter.coinBalance).toBe(10);

      // Second activity on day 7: idempotent, no duplicate coins
      await activityService.log(freeUser._id, 'second_action', new Date('2026-11-07T14:00:00.000Z'));
      const ledgerEntriesAfter = await CoinLedger.find({ userId: freeUser._id, reason: 'streak_7' });
      expect(ledgerEntriesAfter).toHaveLength(1);

      // Day 8 activity: streak is 8 (not 7), no additional milestone payment
      setClock({ now: () => new Date('2026-11-08T10:00:00.000Z') });
      await activityService.log(freeUser._id, 'day_8_action', new Date('2026-11-08T10:00:00.000Z'));
      const ledgerEntriesDay8 = await CoinLedger.find({ userId: freeUser._id, reason: 'streak_7' });
      expect(ledgerEntriesDay8).toHaveLength(1);
    });

    it('allows earning 7-day milestone again on a new streak after a break', async () => {
      // First 7-day streak
      for (let day = 1; day <= 7; day++) {
        const dateStr = `2026-11-${String(day).padStart(2, '0')}`;
        setClock({ now: () => new Date(`${dateStr}T10:00:00.000Z`) });
        await activityService.log(freeUser._id, 'action', new Date(`${dateStr}T10:00:00.000Z`));
      }

      let entries = await CoinLedger.find({ userId: freeUser._id, reason: 'streak_7' });
      expect(entries).toHaveLength(1);
      expect(entries[0].refId).toBe('2026-11-01');

      // Streak breaks (days 8, 9, 10 missed)
      // New streak starts on 2026-11-11 and continues to 2026-11-17 (7 days)
      for (let day = 11; day <= 17; day++) {
        const dateStr = `2026-11-${String(day).padStart(2, '0')}`;
        setClock({ now: () => new Date(`${dateStr}T10:00:00.000Z`) });
        await activityService.log(freeUser._id, 'action_new', new Date(`${dateStr}T10:00:00.000Z`));
      }

      entries = await CoinLedger.find({ userId: freeUser._id, reason: 'streak_7' });
      expect(entries).toHaveLength(2);
      expect(entries.map((e) => e.refId)).toContain('2026-11-01');
      expect(entries.map((e) => e.refId)).toContain('2026-11-11'); // New start date!

      const userAfter = await User.findById(freeUser._id);
      expect(userAfter.coinBalance).toBe(20);
    });

    it('awards 50 coins on extending streak to 30 days', async () => {
      // Create 29 consecutive days
      const days = [];
      for (let i = 1; i <= 29; i++) {
        days.push({
          userId: freeUser._id,
          date: `2026-10-${String(i).padStart(2, '0')}`,
          count: 1,
        });
      }
      await ActivityDay.create(days);

      // On day 30, log activity to reach exactly 30
      setClock({ now: () => new Date('2026-10-30T10:00:00.000Z') });
      await activityService.log(freeUser._id, 'day_30_action', new Date('2026-10-30T10:00:00.000Z'));

      const entries = await CoinLedger.find({ userId: freeUser._id, reason: 'streak_30' });
      expect(entries).toHaveLength(1);
      expect(entries[0].delta).toBe(50);
      expect(entries[0].refId).toBe('2026-10-01');
      expect(entries[0].meta.capped).toBe(false);
    });
  });

  describe('4. GET /api/streak Returns freezeAvailable and nextMilestone', () => {
    it('returns freezeAvailable true and nextMilestone 7 for premium user without streak', async () => {
      setClock({ now: () => new Date('2026-11-05T12:00:00.000Z') });

      const res = await request(app)
        .get('/api/streak')
        .set('Authorization', `Bearer ${premiumUserToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.freezeAvailable).toBe(true);
      expect(res.body.data.nextMilestone).toBe(7);
      expect(res.body.data.current).toBe(0);
    });

    it('returns freezeAvailable false for free user', async () => {
      setClock({ now: () => new Date('2026-11-05T12:00:00.000Z') });

      const res = await request(app)
        .get('/api/streak')
        .set('Authorization', `Bearer ${freeUserToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.freezeAvailable).toBe(false);
      expect(res.body.data.nextMilestone).toBe(7);
    });

    it('returns nextMilestone 30 when current streak is 7', async () => {
      setClock({ now: () => new Date('2026-11-07T12:00:00.000Z') });

      const days = [];
      for (let i = 1; i <= 7; i++) {
        days.push({
          userId: freeUser._id,
          date: `2026-11-${String(i).padStart(2, '0')}`,
          count: 1,
        });
      }
      await ActivityDay.create(days);

      const res = await request(app)
        .get('/api/streak')
        .set('Authorization', `Bearer ${freeUserToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.current).toBe(7);
      expect(res.body.data.nextMilestone).toBe(30);
    });
  });
});

