import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { User } from '../../src/models/User.js';
import { CoinLedger } from '../../src/models/CoinLedger.js';
import { isPremium, purchasePass } from '../../src/services/premiumService.js';
import { EVENTS, on } from '../../src/utils/events.js';
import { ECONOMY } from '../../src/config/economy.js';

describe('Unit: Premium Pass Service (premiumService.js)', () => {
  let mongoReplSet;
  let testUser;

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(mongoReplSet.getUri());
    await User.init();
    await CoinLedger.init();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoReplSet.stop();
  });

  beforeEach(async () => {
    await User.deleteMany({});
    await CoinLedger.deleteMany({});

    testUser = await User.create({
      name: 'Premium Student',
      email: 'student.premium@test.edu',
      passwordHash: 'dummyhash1234567890',
      role: 'student',
      coinBalance: 200,
    });
  });

  describe('isPremium(user, clock)', () => {
    it('returns false for null or undefined user', () => {
      expect(isPremium(null)).toBe(false);
      expect(isPremium(undefined)).toBe(false);
    });

    it('returns false when premiumUntil is null or missing', () => {
      expect(isPremium({ premiumUntil: null })).toBe(false);
      expect(isPremium({})).toBe(false);
    });

    it('returns true when premiumUntil is in the future relative to clock', () => {
      const fixedNow = new Date('2026-11-01T12:00:00.000Z');
      const future = new Date('2026-11-08T12:00:00.000Z');
      expect(isPremium({ premiumUntil: future }, fixedNow)).toBe(true);
    });

    it('returns false when premiumUntil has expired relative to clock', () => {
      const fixedNow = new Date('2026-11-08T12:00:01.000Z');
      const past = new Date('2026-11-08T12:00:00.000Z');
      expect(isPremium({ premiumUntil: past }, fixedNow)).toBe(false);
    });

    it('returns false when premiumUntil equals clock exact timestamp', () => {
      const exactTime = new Date('2026-11-08T12:00:00.000Z');
      expect(isPremium({ premiumUntil: exactTime }, exactTime)).toBe(false);
    });
  });

  describe('purchasePass(userId, plan, idempotencyKey, clock)', () => {
    it('successfully purchases 7d pass and spends 60 coins', async () => {
      const fixedNow = new Date('2026-11-01T10:00:00.000Z');
      let emittedEvent = null;
      const unsubscribe = on(EVENTS.PREMIUM_PURCHASED, (data) => {
        emittedEvent = data;
      });

      const res = await purchasePass(testUser._id, '7d', 'idem-7d-01', fixedNow);

      expect(res.isPremium).toBe(true);
      const expectedEnd = new Date(fixedNow.getTime() + 7 * 24 * 60 * 60 * 1000);
      expect(new Date(res.premiumUntil).toISOString()).toBe(expectedEnd.toISOString());
      expect(res.balance).toBe(200 - ECONOMY.PREMIUM_PASS_7_DAYS_COST);

      const userInDb = await User.findById(testUser._id);
      expect(userInDb.coinBalance).toBe(140);
      expect(userInDb.premiumUntil.toISOString()).toBe(expectedEnd.toISOString());

      const ledger = await CoinLedger.findOne({ userId: testUser._id, refId: 'idem-7d-01' });
      expect(ledger).toBeTruthy();
      expect(ledger.delta).toBe(-60);
      expect(ledger.reason).toBe('premium_pass');

      expect(emittedEvent).toBeTruthy();
      expect(emittedEvent.userId).toBe(String(testUser._id));
      expect(emittedEvent.plan).toBe('7d');

      unsubscribe();
    });

    it('successfully purchases 30d pass and spends 150 coins', async () => {
      const fixedNow = new Date('2026-11-01T10:00:00.000Z');
      const res = await purchasePass(testUser._id, '30d', 'idem-30d-01', fixedNow);

      expect(res.isPremium).toBe(true);
      const expectedEnd = new Date(fixedNow.getTime() + 30 * 24 * 60 * 60 * 1000);
      expect(new Date(res.premiumUntil).toISOString()).toBe(expectedEnd.toISOString());
      expect(res.balance).toBe(200 - ECONOMY.PREMIUM_PASS_30_DAYS_COST);

      const userInDb = await User.findById(testUser._id);
      expect(userInDb.coinBalance).toBe(50);
    });

    it('extends an already active pass from its current expiry date, not from now', async () => {
      const fixedNow = new Date('2026-11-01T10:00:00.000Z');
      // Give user active pass until Nov 5
      const activeUntil = new Date('2026-11-05T10:00:00.000Z');
      await User.findByIdAndUpdate(testUser._id, { premiumUntil: activeUntil });

      const res = await purchasePass(testUser._id, '7d', 'idem-extend-01', fixedNow);

      // Should extend from Nov 5, not Nov 1
      const expectedEnd = new Date(activeUntil.getTime() + 7 * 24 * 60 * 60 * 1000);
      expect(new Date(res.premiumUntil).toISOString()).toBe(expectedEnd.toISOString());
      expect(res.balance).toBe(140);
    });

    it('extends an expired pass from now, not from the expired past date', async () => {
      const fixedNow = new Date('2026-11-10T10:00:00.000Z');
      const expiredDate = new Date('2026-11-01T10:00:00.000Z');
      await User.findByIdAndUpdate(testUser._id, { premiumUntil: expiredDate });

      const res = await purchasePass(testUser._id, '7d', 'idem-expired-01', fixedNow);

      const expectedEnd = new Date(fixedNow.getTime() + 7 * 24 * 60 * 60 * 1000);
      expect(new Date(res.premiumUntil).toISOString()).toBe(expectedEnd.toISOString());
    });

    it('idempotent replay with same idempotencyKey does not charge twice or extend pass twice', async () => {
      const fixedNow = new Date('2026-11-01T10:00:00.000Z');
      const res1 = await purchasePass(testUser._id, '7d', 'idem-replay-01', fixedNow);
      expect(res1.balance).toBe(140);

      let replayEmitted = false;
      const unsubscribe = on(EVENTS.PREMIUM_PURCHASED, () => {
        replayEmitted = true;
      });

      const res2 = await purchasePass(testUser._id, '7d', 'idem-replay-01', fixedNow);
      expect(res2.balance).toBe(140);
      expect(new Date(res2.premiumUntil).toISOString()).toBe(new Date(res1.premiumUntil).toISOString());
      expect(res2.replayed).toBe(true);
      expect(replayEmitted).toBe(false);

      const ledgerEntries = await CoinLedger.find({ userId: testUser._id, refId: 'idem-replay-01' });
      expect(ledgerEntries).toHaveLength(1);

      unsubscribe();
    });

    it('throws 409 INSUFFICIENT_COINS when balance is too low', async () => {
      await User.findByIdAndUpdate(testUser._id, { coinBalance: 20 });
      const fixedNow = new Date('2026-11-01T10:00:00.000Z');

      await expect(
        purchasePass(testUser._id, '7d', 'idem-short-01', fixedNow)
      ).rejects.toMatchObject({
        status: 409,
        code: 'INSUFFICIENT_COINS',
      });

      const userInDb = await User.findById(testUser._id);
      expect(userInDb.coinBalance).toBe(20);
      expect(userInDb.premiumUntil).toBeNull();
    });

    it('throws 400 INVALID_PLAN for unrecognized plan', async () => {
      await expect(
        purchasePass(testUser._id, '90d', 'idem-inv-01')
      ).rejects.toMatchObject({
        status: 400,
        code: 'INVALID_PLAN',
      });
    });

    it('throws 400 IDEMPOTENCY_KEY_REQUIRED when key is missing or blank', async () => {
      await expect(
        purchasePass(testUser._id, '7d', '')
      ).rejects.toMatchObject({
        status: 400,
        code: 'IDEMPOTENCY_KEY_REQUIRED',
      });
    });
  });
});
