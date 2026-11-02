import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { CoinLedger } from '../../src/models/CoinLedger.js';
import { ECONOMY } from '../../src/config/economy.js';
import * as ledgerService from '../../src/services/ledgerService.js';
import { registerListeners } from '../../src/services/listeners/index.js';
import { EVENTS, emit, on } from '../../src/utils/events.js';
import { setClock, resetClock } from '../../src/utils/time.js';
import { signToken } from '../../src/services/authService.js';

describe('Integration: SkillCoins Ledger & Economy', () => {
  let mongoReplSet;
  let app;
  let testStudent;
  let studentToken;

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    const uri = mongoReplSet.getUri();
    await mongoose.connect(uri);

    // Ensure all model indexes are created
    await User.init();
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
    await User.deleteMany({});
    await CoinLedger.deleteMany({});
    resetClock();

    testStudent = await User.create({
      name: 'Test Student',
      email: 'student@test.edu',
      passwordHash: 'dummyhashedpassword123456',
      role: 'student',
      college: 'Tech Campus',
      coinBalance: 0,
    });
    studentToken = signToken(testStudent);
  });

  describe('1. Signup Bonus Event Listener & Idempotency', () => {
    const waitFor = async (predicate, timeoutMs = 3000, intervalMs = 50) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        await new Promise((resolve) => setTimeout(resolve, intervalMs));
        const result = await predicate();
        if (result) return result;
      }
      return predicate();
    };

    test('signup grants exactly 100 once even if the event fires twice', async () => {
      const studentId = testStudent._id.toString();

      // Fire user.registered event first time
      emit(EVENTS.USER_REGISTERED, {
        userId: studentId,
        role: 'student',
      });

      // Wait until listener finishes awarding signup bonus
      await waitFor(async () => {
        const user = await User.findById(studentId);
        return user && user.coinBalance === ECONOMY.SIGNUP_BONUS;
      });

      let user = await User.findById(studentId);
      expect(user.coinBalance).toBe(ECONOMY.SIGNUP_BONUS);
      expect(user.coinBalance).toBe(100);

      // Fire user.registered event a second time with same userId
      emit(EVENTS.USER_REGISTERED, {
        userId: studentId,
        role: 'student',
      });

      // Apply the same wait to the second emit
      await waitFor(async () => {
        const user = await User.findById(studentId);
        return user && user.coinBalance === 100;
      });

      user = await User.findById(studentId);
      expect(user.coinBalance).toBe(100); // Balance remains 100

      const ledgerEntries = await CoinLedger.find({
        userId: studentId,
        reason: 'signup_bonus',
      });
      expect(ledgerEntries).toHaveLength(1);
      expect(ledgerEntries[0].delta).toBe(100);
      expect(ledgerEntries[0].balanceAfter).toBe(100);
      expect(ledgerEntries[0].type).toBe('earn');
    });

    test('signup event for requester does not award signup bonus', async () => {
      const requester = await User.create({
        name: 'Requester Org',
        email: 'org@test.edu',
        passwordHash: 'dummyhashedpassword123456',
        role: 'requester',
        coinBalance: 0,
      });

      emit(EVENTS.USER_REGISTERED, {
        userId: requester._id.toString(),
        role: 'requester',
      });

      await waitFor(async () => {
        const updated = await User.findById(requester._id);
        return updated && updated.coinBalance === 0;
      });

      const updated = await User.findById(requester._id);
      expect(updated.coinBalance).toBe(0);

      const count = await CoinLedger.countDocuments({ userId: requester._id });
      expect(count).toBe(0);
    });
  });

  describe('2. Parallel Spends & Conditional Update Guard', () => {
    test('20 parallel spends of 10 against a balance of 100 succeed exactly 10 times', async () => {
      // Setup user with balance of exactly 100
      await User.updateOne({ _id: testStudent._id }, { $set: { coinBalance: 100 } });

      const parallelCalls = Array.from({ length: 20 }, (_, i) =>
        ledgerService.spend(
          testStudent._id,
          10,
          'task_boost',
          `ref_parallel_${i}`,
          { attempt: i }
        )
      );

      const results = await Promise.allSettled(parallelCalls);

      const successes = results.filter((r) => r.status === 'fulfilled');
      const failures = results.filter((r) => r.status === 'rejected');

      expect(successes).toHaveLength(10);
      expect(failures).toHaveLength(10);

      // All failures must be 409 INSUFFICIENT_COINS
      for (const fail of failures) {
        expect(fail.reason.status).toBe(409);
        expect(fail.reason.code).toBe('INSUFFICIENT_COINS');
      }

      // Balance must be exactly 0, never negative
      const finalUser = await User.findById(testStudent._id);
      expect(finalUser.coinBalance).toBe(0);

      const spendCount = await CoinLedger.countDocuments({
        userId: testStudent._id,
        type: 'spend',
      });
      expect(spendCount).toBe(10);
    });
  });

  describe('3. Idempotent Replays', () => {
    test('calling earn twice with same (userId, reason, refId) returns first result and changes nothing', async () => {
      const res1 = await ledgerService.earn(
        testStudent._id,
        15,
        'profile_badge',
        'ref_idemp_earn',
        { step: 1 },
        { capped: false }
      );
      expect(res1.balanceAfter).toBe(15);

      const res2 = await ledgerService.earn(
        testStudent._id,
        15,
        'profile_badge',
        'ref_idemp_earn',
        { step: 2 },
        { capped: false }
      );

      expect(res2.balanceAfter).toBe(15);
      expect(res2.id || res2._id.toString()).toBe(res1.id || res1._id.toString());

      const user = await User.findById(testStudent._id);
      expect(user.coinBalance).toBe(15);

      const entries = await CoinLedger.find({
        userId: testStudent._id,
        reason: 'profile_badge',
        refId: 'ref_idemp_earn',
      });
      expect(entries).toHaveLength(1);
    });

    test('calling spend twice with same (userId, reason, refId) returns first result and does not deduct again', async () => {
      await User.updateOne({ _id: testStudent._id }, { $set: { coinBalance: 50 } });

      const res1 = await ledgerService.spend(
        testStudent._id,
        20,
        'premium_access',
        'ref_idemp_spend'
      );
      expect(res1.balanceAfter).toBe(30);

      const res2 = await ledgerService.spend(
        testStudent._id,
        20,
        'premium_access',
        'ref_idemp_spend'
      );
      expect(res2.balanceAfter).toBe(30);

      const user = await User.findById(testStudent._id);
      expect(user.coinBalance).toBe(30);

      const entries = await CoinLedger.find({
        userId: testStudent._id,
        reason: 'premium_access',
        refId: 'ref_idemp_spend',
      });
      expect(entries).toHaveLength(1);
    });
  });

  describe('4. Hold then Release Restores the Balance Once', () => {
    test('hold then release restores the balance once, repeated release changes nothing', async () => {
      await User.updateOne({ _id: testStudent._id }, { $set: { coinBalance: 50 } });

      // Place hold
      const holdRes = await ledgerService.hold(
        testStudent._id,
        ECONOMY.PAID_WORK_STAKE,
        'paid_work_stake',
        'app_stake_99'
      );
      expect(holdRes.delta).toBe(-30);
      expect(holdRes.type).toBe('hold');
      expect(holdRes.balanceAfter).toBe(20);

      let user = await User.findById(testStudent._id);
      expect(user.coinBalance).toBe(20);

      // Release hold first time
      const releaseRes1 = await ledgerService.release(testStudent._id, 'app_stake_99');
      expect(releaseRes1.delta).toBe(30);
      expect(releaseRes1.type).toBe('release');
      expect(releaseRes1.balanceAfter).toBe(50);

      user = await User.findById(testStudent._id);
      expect(user.coinBalance).toBe(50);

      // Release hold second time (replay)
      const releaseRes2 = await ledgerService.release(testStudent._id, 'app_stake_99');
      expect(releaseRes2.id || releaseRes2._id.toString()).toBe(releaseRes1.id || releaseRes1._id.toString());

      // Balance must remain 50
      user = await User.findById(testStudent._id);
      expect(user.coinBalance).toBe(50);

      const releaseCount = await CoinLedger.countDocuments({
        userId: testStudent._id,
        refId: 'app_stake_99',
        type: 'release',
      });
      expect(releaseCount).toBe(1);
    });
  });

  describe('5. Forfeit Does Not Return Coins', () => {
    test('forfeit marks a hold as lost with delta 0, repeated forfeit changes nothing, release fails', async () => {
      await User.updateOne({ _id: testStudent._id }, { $set: { coinBalance: 60 } });

      // Place hold
      await ledgerService.hold(
        testStudent._id,
        30,
        'paid_work_stake',
        'app_stake_forfeit_1'
      );

      let user = await User.findById(testStudent._id);
      expect(user.coinBalance).toBe(30);

      // Forfeit hold
      const forfeitRes1 = await ledgerService.forfeit(testStudent._id, 'app_stake_forfeit_1');
      expect(forfeitRes1.delta).toBe(0);
      expect(forfeitRes1.type).toBe('forfeit');
      expect(forfeitRes1.balanceAfter).toBe(30);

      user = await User.findById(testStudent._id);
      expect(user.coinBalance).toBe(30); // Coins are not returned

      // Forfeit second time (idempotency)
      const forfeitRes2 = await ledgerService.forfeit(testStudent._id, 'app_stake_forfeit_1');
      expect(forfeitRes2.id || forfeitRes2._id.toString()).toBe(forfeitRes1.id || forfeitRes1._id.toString());

      user = await User.findById(testStudent._id);
      expect(user.coinBalance).toBe(30);

      // Attempting to release after forfeit must fail with 409 HOLD_ALREADY_SETTLED
      await expect(
        ledgerService.release(testStudent._id, 'app_stake_forfeit_1')
      ).rejects.toMatchObject({
        status: 409,
        code: 'HOLD_ALREADY_SETTLED',
      });
    });
  });

  describe('6. Daily Earning Cap Enforced Across Calls', () => {
    test('cap enforced across calls; part over cap is skipped and indicated in result', async () => {
      // Set fixed clock to 10:00 AM IST on Nov 2, 2026
      setClock({
        now: () => new Date('2026-11-02T04:30:00.000Z'), // 10:00 AM IST
      });

      // Call 1: earn 25 (under 40 cap)
      const e1 = await ledgerService.earn(
        testStudent._id,
        25,
        'task_accepted',
        'task_call_1',
        {},
        { capped: true }
      );
      expect(e1.creditedAmount).toBe(25);
      expect(e1.skippedAmount).toBe(0);
      expect(e1.delta).toBe(25);
      expect(e1.balanceAfter).toBe(25);

      // Call 2: earn 25 (cap remaining is 15)
      const e2 = await ledgerService.earn(
        testStudent._id,
        25,
        'task_accepted',
        'task_call_2',
        {},
        { capped: true }
      );
      expect(e2.creditedAmount).toBe(15);
      expect(e2.skippedAmount).toBe(10);
      expect(e2.delta).toBe(15);
      expect(e2.balanceAfter).toBe(40);

      // Call 3: earn 20 (cap reached, remaining is 0)
      const e3 = await ledgerService.earn(
        testStudent._id,
        20,
        'task_accepted',
        'task_call_3',
        {},
        { capped: true }
      );
      expect(e3.creditedAmount).toBe(0);
      expect(e3.skippedAmount).toBe(20);
      expect(e3.delta).toBe(0);
      expect(e3.balanceAfter).toBe(40);

      // Call 4: one-time award with capped false bypasses cap completely
      const e4 = await ledgerService.earn(
        testStudent._id,
        100,
        'signup_bonus',
        'signup_ref_award',
        {},
        { capped: false }
      );
      expect(e4.creditedAmount).toBe(100);
      expect(e4.skippedAmount).toBe(0);
      expect(e4.delta).toBe(100);
      expect(e4.balanceAfter).toBe(140);

      // Advance clock to next IST day (Nov 3, 2026 10:00 AM IST)
      setClock({
        now: () => new Date('2026-11-03T04:30:00.000Z'),
      });

      // Call 5: new day, daily cap is fresh again
      const e5 = await ledgerService.earn(
        testStudent._id,
        30,
        'task_accepted',
        'task_call_next_day',
        {},
        { capped: true }
      );
      expect(e5.creditedAmount).toBe(30);
      expect(e5.skippedAmount).toBe(0);
      expect(e5.delta).toBe(30);
      expect(e5.balanceAfter).toBe(170);

      resetClock();
    });
  });

  describe('7. Reconcile Detects a Manually Corrupted Balance', () => {
    test('reconcile detects a manually corrupted balance and can autoFix', async () => {
      // Legit transactions
      await ledgerService.earn(testStudent._id, 100, 'signup_bonus', 'init_signup', {}, { capped: false });
      await ledgerService.earn(testStudent._id, 20, 'task_accepted', 'task_1', {}, { capped: true });
      await ledgerService.spend(testStudent._id, 10, 'boost', 'boost_1');

      // Ledger total: 100 + 20 - 10 = 110
      let report = await ledgerService.reconcile(testStudent._id);
      expect(report.matched).toBe(true);
      expect(report.mismatch).toBe(false);
      expect(report.cachedBalance).toBe(110);
      expect(report.ledgerBalance).toBe(110);
      expect(report.difference).toBe(0);

      // Manually corrupt user's cached coinBalance
      await User.updateOne({ _id: testStudent._id }, { $set: { coinBalance: 999 } });

      // Reconcile detects mismatch
      report = await ledgerService.reconcile(testStudent._id);
      expect(report.matched).toBe(false);
      expect(report.mismatch).toBe(true);
      expect(report.cachedBalance).toBe(999);
      expect(report.ledgerBalance).toBe(110);
      expect(report.difference).toBe(889);

      // Reconcile with autoFix: true corrects the corrupted balance
      const fixReport = await ledgerService.reconcile(testStudent._id, { autoFix: true });
      expect(fixReport.fixed).toBe(true);

      const fixedUser = await User.findById(testStudent._id);
      expect(fixedUser.coinBalance).toBe(110);
    });
  });

  describe('8. Domain Event coin.changed', () => {
    test('emits coin.changed after mutations', async () => {
      const events = [];
      const unsub = on(EVENTS.COIN_CHANGED, (payload) => {
        events.push(payload);
      });

      await ledgerService.earn(testStudent._id, 50, 'bonus', 'evt_earn_1', {}, { capped: false });
      await ledgerService.spend(testStudent._id, 20, 'purchase', 'evt_spend_1');

      unsub();

      expect(events).toHaveLength(2);
      expect(events[0]).toMatchObject({
        userId: testStudent._id.toString(),
        delta: 50,
        reason: 'bonus',
      });
      expect(events[1]).toMatchObject({
        userId: testStudent._id.toString(),
        delta: -20,
        reason: 'purchase',
      });
    });
  });

  describe('9. Wallet Endpoints (GET /api/wallet & GET /api/wallet/history)', () => {
    test('GET /api/wallet returns 401 if unauthenticated', async () => {
      const res = await request(app).get('/api/wallet');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    test('GET /api/wallet returns current balance and latest 10 entries', async () => {
      await User.updateOne({ _id: testStudent._id }, { $set: { coinBalance: 200 } });

      // Create 15 ledger entries
      for (let i = 1; i <= 15; i++) {
        await CoinLedger.create({
          userId: testStudent._id,
          delta: 10,
          type: 'earn',
          reason: `seed_reason_${i}`,
          refId: `seed_ref_${i}`,
          balanceAfter: i * 10,
          createdAt: new Date(Date.now() + i * 1000),
        });
      }

      const res = await request(app)
        .get('/api/wallet')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.balance).toBe(200);
      expect(res.body.data.entries).toHaveLength(10);
      // Newest first
      expect(res.body.data.entries[0].refId).toBe('seed_ref_15');
      expect(res.body.data.entries[0].id).toBeDefined();
    });

    test('GET /api/wallet/history supports pagination', async () => {
      for (let i = 1; i <= 25; i++) {
        await CoinLedger.create({
          userId: testStudent._id,
          delta: 5,
          type: 'earn',
          reason: `history_reason_${i}`,
          refId: `history_ref_${i}`,
          balanceAfter: i * 5,
          createdAt: new Date(Date.now() + i * 1000),
        });
      }

      const resPage1 = await request(app)
        .get('/api/wallet/history?page=1&limit=10')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(resPage1.status).toBe(200);
      expect(resPage1.body.success).toBe(true);
      expect(resPage1.body.data.page).toBe(1);
      expect(resPage1.body.data.limit).toBe(10);
      expect(resPage1.body.data.total).toBe(25);
      expect(resPage1.body.data.items).toHaveLength(10);
      expect(resPage1.body.data.items[0].refId).toBe('history_ref_25');

      const resPage3 = await request(app)
        .get('/api/wallet/history?page=3&limit=10')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(resPage3.status).toBe(200);
      expect(resPage3.body.data.items).toHaveLength(5);
    });
  });
});
