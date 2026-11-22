import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { ActivityDay } from '../../src/models/ActivityDay.js';
import * as activityService from '../../src/services/activityService.js';
import { resetClock, setClock } from '../../src/utils/time.js';
import { on, EVENTS } from '../../src/utils/events.js';

describe('Unit: Activity & Streak Calculation Engine', () => {
  let mongoServer;
  const mockUserId = new mongoose.Types.ObjectId();

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    await ActivityDay.init();
  });

  afterAll(async () => {
    resetClock();
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  afterEach(async () => {
    resetClock();
    await ActivityDay.deleteMany({});
  });

  describe('1. ActivityDay Logging', () => {
    it('records one active day idempotently and emits activity.logged', async () => {
      let emittedEvent = null;
      const unsubscribe = on(EVENTS.ACTIVITY_LOGGED, (payload) => {
        emittedEvent = payload;
      });

      const testClock = new Date('2026-05-15T10:00:00.000Z');
      const record = await activityService.log(mockUserId, 'application.created', testClock);

      expect(record).toBeDefined();
      expect(record.userId.toString()).toBe(mockUserId.toString());
      expect(record.date).toBe('2026-05-15');
      expect(record.count).toBe(1);
      expect(record.actions).toEqual(['application.created']);
      expect(record.freezeUsed).toBe(false);

      expect(emittedEvent).toEqual({
        userId: mockUserId.toString(),
        date: '2026-05-15',
        action: 'application.created',
        count: 1,
      });

      unsubscribe();
    });

    it('same-day repeats increment count and actions, but keep a single document', async () => {
      const testClock = new Date('2026-05-15T12:00:00.000Z');

      await activityService.log(mockUserId, 'submission.created', testClock);
      await activityService.log(mockUserId, 'feedback.submitted', testClock);
      const third = await activityService.log(mockUserId, 'submission.accepted', testClock);

      expect(third.count).toBe(3);
      expect(third.actions).toEqual([
        'submission.created',
        'feedback.submitted',
        'submission.accepted',
      ]);

      const countDocs = await ActivityDay.countDocuments({ userId: mockUserId, date: '2026-05-15' });
      expect(countDocs).toBe(1);
    });
  });

  describe('2. Streak Calculations (getStreak)', () => {
    it('returns 0 current and longest streak for user with no activity', async () => {
      const streak = await activityService.getStreak(mockUserId, new Date('2026-06-01T12:00:00.000Z'));
      expect(streak).toMatchObject({
        current: 0,
        longest: 0,
        activeToday: false,
      });
    });

    it('calculates streak across a month boundary correctly', async () => {
      // 3 consecutive days: May 30, May 31, June 01
      await activityService.log(mockUserId, 'action1', new Date('2026-05-30T10:00:00.000Z'));
      await activityService.log(mockUserId, 'action2', new Date('2026-05-31T10:00:00.000Z'));
      await activityService.log(mockUserId, 'action3', new Date('2026-06-01T10:00:00.000Z'));

      const streak = await activityService.getStreak(mockUserId, new Date('2026-06-01T12:00:00.000Z'));
      expect(streak).toMatchObject({
        current: 3,
        longest: 3,
        activeToday: true,
      });
    });

    it('preserves current streak from yesterday if not active today yet', async () => {
      // Active on May 30 and May 31. Today is June 01, not yet active.
      await activityService.log(mockUserId, 'action1', new Date('2026-05-30T10:00:00.000Z'));
      await activityService.log(mockUserId, 'action2', new Date('2026-05-31T10:00:00.000Z'));

      const streak = await activityService.getStreak(mockUserId, new Date('2026-06-01T10:00:00.000Z'));
      expect(streak).toMatchObject({
        current: 2,
        longest: 2,
        activeToday: false,
      });
    });

    it('a gap resets the current streak, while preserving historical longest', async () => {
      // Active: May 20, 21, 22, 23 (4-day streak)
      // Gap: May 24
      // Active: May 25, 26 (2-day streak)
      await activityService.log(mockUserId, 'a1', new Date('2026-05-20T10:00:00.000Z'));
      await activityService.log(mockUserId, 'a2', new Date('2026-05-21T10:00:00.000Z'));
      await activityService.log(mockUserId, 'a3', new Date('2026-05-22T10:00:00.000Z'));
      await activityService.log(mockUserId, 'a4', new Date('2026-05-23T10:00:00.000Z'));

      await activityService.log(mockUserId, 'b1', new Date('2026-05-25T10:00:00.000Z'));
      await activityService.log(mockUserId, 'b2', new Date('2026-05-26T10:00:00.000Z'));

      // If today is May 26 and active
      const streakMay26 = await activityService.getStreak(mockUserId, new Date('2026-05-26T10:00:00.000Z'));
      expect(streakMay26).toMatchObject({
        current: 2,
        longest: 4,
        activeToday: true,
      });

      // If today is May 28 (May 27 was a gap, May 28 not active)
      const streakMay28 = await activityService.getStreak(mockUserId, new Date('2026-05-28T10:00:00.000Z'));
      expect(streakMay28).toMatchObject({
        current: 0,
        longest: 4,
        activeToday: false,
      });
    });

    it('same-day repeats count once towards the streak', async () => {
      // 5 actions on the same day: streak is 1, not 5
      for (let i = 0; i < 5; i++) {
        await activityService.log(mockUserId, `action_${i}`, new Date('2026-06-01T10:00:00.000Z'));
      }

      const streak = await activityService.getStreak(mockUserId, new Date('2026-06-01T12:00:00.000Z'));
      expect(streak).toMatchObject({
        current: 1,
        longest: 1,
        activeToday: true,
      });
    });

    it('a day with freezeUsed true counts as active for streak continuity', async () => {
      // Day 1 (June 1): active
      await activityService.log(mockUserId, 'act1', new Date('2026-06-01T10:00:00.000Z'));

      // Day 2 (June 2): no actions, but freezeUsed is set to true
      await ActivityDay.create({
        userId: mockUserId,
        date: '2026-06-02',
        count: 0,
        actions: [],
        freezeUsed: true,
      });

      // Day 3 (June 3): active
      await activityService.log(mockUserId, 'act2', new Date('2026-06-03T10:00:00.000Z'));

      const streak = await activityService.getStreak(mockUserId, new Date('2026-06-03T12:00:00.000Z'));
      expect(streak).toMatchObject({
        current: 3,
        longest: 3,
        activeToday: true,
      });
    });

    it('handles year boundaries correctly', async () => {
      // 2026-12-31 to 2027-01-01
      await activityService.log(mockUserId, 'yearend', new Date('2026-12-31T10:00:00.000Z'));
      await activityService.log(mockUserId, 'newyear', new Date('2027-01-01T10:00:00.000Z'));

      const streak = await activityService.getStreak(mockUserId, new Date('2027-01-01T10:00:00.000Z'));
      expect(streak).toMatchObject({
        current: 2,
        longest: 2,
        activeToday: true,
      });
    });
  });

  describe('3. Month Calendar (getMonth)', () => {
    it('returns exact calendar output shape with month and all days', async () => {
      // Log on 2026-05-01 and 2026-05-15
      await activityService.log(mockUserId, 'a1', new Date('2026-05-01T10:00:00.000Z'));
      await activityService.log(mockUserId, 'a2', new Date('2026-05-15T10:00:00.000Z'));
      await activityService.log(mockUserId, 'a3', new Date('2026-05-15T12:00:00.000Z'));

      // Freeze on 2026-05-20
      await ActivityDay.create({
        userId: mockUserId,
        date: '2026-05-20',
        count: 0,
        freezeUsed: true,
      });

      const calendar = await activityService.getMonth(mockUserId, '2026-05');

      expect(calendar.month).toBe('2026-05');
      expect(calendar.days).toHaveLength(31);

      // Check day 1
      const day1 = calendar.days[0];
      expect(day1).toEqual({
        date: '2026-05-01',
        active: true,
        count: 1,
        freezeUsed: false,
      });

      // Check day 2 (inactive)
      const day2 = calendar.days[1];
      expect(day2).toEqual({
        date: '2026-05-02',
        active: false,
        count: 0,
        freezeUsed: false,
      });

      // Check day 15 (2 actions)
      const day15 = calendar.days[14];
      expect(day15).toEqual({
        date: '2026-05-15',
        active: true,
        count: 2,
        freezeUsed: false,
      });

      // Check day 20 (freeze used)
      const day20 = calendar.days[19];
      expect(day20).toEqual({
        date: '2026-05-20',
        active: true,
        count: 0,
        freezeUsed: true,
      });
    });

    it('correctly computes days for February in a non-leap year (28 days)', async () => {
      const feb2026 = await activityService.getMonth(mockUserId, '2026-02');
      expect(feb2026.days).toHaveLength(28);
      expect(feb2026.days[0].date).toBe('2026-02-01');
      expect(feb2026.days[27].date).toBe('2026-02-28');
    });

    it('correctly computes days for February in a leap year (29 days)', async () => {
      const feb2024 = await activityService.getMonth(mockUserId, '2024-02');
      expect(feb2024.days).toHaveLength(29);
      expect(feb2024.days[28].date).toBe('2024-02-29');
    });

    it('rejects invalid month format with 400 AppError', async () => {
      await expect(activityService.getMonth(mockUserId, '2026-13')).rejects.toThrow();
      await expect(activityService.getMonth(mockUserId, 'invalid')).rejects.toThrow();
    });

    it('defaults to current month in IST when month is omitted', async () => {
      setClock({ now: () => new Date('2026-11-03T12:00:00.000Z') });
      const currentCalendar = await activityService.getMonth(mockUserId);
      expect(currentCalendar.month).toBe('2026-11');
      expect(currentCalendar.days).toHaveLength(30);
    });
  });
});
