import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { User } from '../../src/models/User.js';
import { CoinLedger } from '../../src/models/CoinLedger.js';
import { Feedback } from '../../src/models/Feedback.js';
import { ECONOMY } from '../../src/config/economy.js';
import * as ledgerService from '../../src/services/ledgerService.js';
import { registerEarningListeners } from '../../src/services/listeners/earningListeners.js';
import { emit, EVENTS } from '../../src/utils/events.js';
import { resetClock } from '../../src/utils/time.js';

describe('Unit: Earning Event Listeners and Coin Rewards', () => {
  let mongoReplSet;

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(mongoReplSet.getUri());
    await User.init();
    await CoinLedger.init();
    await Feedback.init();
    registerEarningListeners();
  });

  afterAll(async () => {
    resetClock();
    await mongoose.disconnect();
    await mongoReplSet.stop();
  });

  beforeEach(async () => {
    resetClock();
    await User.deleteMany({});
    await CoinLedger.deleteMany({});
    await Feedback.deleteMany({});
  });

  const waitFor = async (predicate, timeoutMs = 3000, intervalMs = 25) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
      const result = await predicate();
      if (result) return result;
    }
    return predicate();
  };

  const createStudent = async (balance = 0) => {
    return User.create({
      name: 'Test Student',
      email: `student_${Date.now()}_${Math.random()}@campus.edu`,
      passwordHash: 'dummyhash1234567890',
      role: 'student',
      college: 'Campus Tech',
      coinBalance: balance,
    });
  };

  const createRequester = async (balance = 0) => {
    return User.create({
      name: 'Test Requester',
      email: `requester_${Date.now()}_${Math.random()}@campus.edu`,
      passwordHash: 'dummyhash1234567890',
      role: 'requester',
      college: 'Campus Tech',
      coinBalance: balance,
    });
  };

  describe('1. profile.completed Awards (+10, profile_complete, refId: userId, capped: false)', () => {
    it('awards +10 coins on profile.completed', async () => {
      const student = await createStudent(0);

      emit(EVENTS.PROFILE_COMPLETED, { userId: student._id.toString() });

      await waitFor(async () => (await ledgerService.getBalance(student._id)) === 10);

      const balance = await ledgerService.getBalance(student._id);
      expect(balance).toBe(ECONOMY.PROFILE_COMPLETE); // 10

      const ledgerEntry = await CoinLedger.findOne({
        userId: student._id,
        reason: 'profile_complete',
      });
      expect(ledgerEntry).toBeDefined();
      expect(ledgerEntry.delta).toBe(10);
      expect(ledgerEntry.refId).toBe(student._id.toString());
      expect(ledgerEntry.meta.capped).toBe(false);
    });

    it('every earning rule pays exactly once even if the event fires twice', async () => {
      const student = await createStudent(0);

      emit(EVENTS.PROFILE_COMPLETED, { userId: student._id.toString() });
      await waitFor(async () => (await ledgerService.getBalance(student._id)) === 10);

      // Emit second time
      emit(EVENTS.PROFILE_COMPLETED, { userId: student._id.toString() });
      await new Promise((r) => setTimeout(r, 50));

      const balance = await ledgerService.getBalance(student._id);
      expect(balance).toBe(10); // Still 10, not 20

      const count = await CoinLedger.countDocuments({
        userId: student._id,
        reason: 'profile_complete',
      });
      expect(count).toBe(1);
    });
  });

  describe('2. submission.accepted Awards (+20 task_accepted, +15 first_task)', () => {
    it('awards student +20 (task_accepted, capped: true) and +15 (first_task, capped: false) on first task', async () => {
      const student = await createStudent(0);
      const projectId = new mongoose.Types.ObjectId().toString();

      emit(EVENTS.SUBMISSION_ACCEPTED, {
        studentId: student._id.toString(),
        projectId,
        submissionId: new mongoose.Types.ObjectId().toString(),
      });

      await waitFor(async () => (await ledgerService.getBalance(student._id)) === 35);

      const balance = await ledgerService.getBalance(student._id);
      expect(balance).toBe(35); // 20 + 15

      const taskAcceptedEntry = await CoinLedger.findOne({
        userId: student._id,
        reason: 'task_accepted',
        refId: projectId,
      });
      expect(taskAcceptedEntry).toBeDefined();
      expect(taskAcceptedEntry.delta).toBe(20);
      expect(taskAcceptedEntry.meta.capped).toBe(true);

      const firstTaskEntry = await CoinLedger.findOne({
        userId: student._id,
        reason: 'first_task',
        refId: student._id.toString(),
      });
      expect(firstTaskEntry).toBeDefined();
      expect(firstTaskEntry.delta).toBe(15);
      expect(firstTaskEntry.meta.capped).toBe(false);
    });

    it('awards +20 for second accepted task, but does NOT repeat first_task award', async () => {
      const student = await createStudent(0);
      const project1 = new mongoose.Types.ObjectId().toString();
      const project2 = new mongoose.Types.ObjectId().toString();

      // First accepted task: +20 + 15 = 35
      emit(EVENTS.SUBMISSION_ACCEPTED, {
        studentId: student._id.toString(),
        projectId: project1,
      });
      await waitFor(async () => (await ledgerService.getBalance(student._id)) === 35);
      expect(await ledgerService.getBalance(student._id)).toBe(35);

      // Second accepted task: +20 only = 55
      emit(EVENTS.SUBMISSION_ACCEPTED, {
        studentId: student._id.toString(),
        projectId: project2,
      });
      await waitFor(async () => (await ledgerService.getBalance(student._id)) === 55);
      expect(await ledgerService.getBalance(student._id)).toBe(55);

      const firstTaskCount = await CoinLedger.countDocuments({
        userId: student._id,
        reason: 'first_task',
      });
      expect(firstTaskCount).toBe(1);
    });

    it('paying submission.accepted twice for same project is strictly idempotent', async () => {
      const student = await createStudent(0);
      const project1 = new mongoose.Types.ObjectId().toString();

      emit(EVENTS.SUBMISSION_ACCEPTED, {
        studentId: student._id.toString(),
        projectId: project1,
      });
      await waitFor(async () => (await ledgerService.getBalance(student._id)) === 35);

      emit(EVENTS.SUBMISSION_ACCEPTED, {
        studentId: student._id.toString(),
        projectId: project1,
      });
      await new Promise((r) => setTimeout(r, 50));

      const balance = await ledgerService.getBalance(student._id);
      expect(balance).toBe(35); // 20 + 15, no duplicate payment
    });
  });

  describe('3. feedback.revealed Awards (+5, feedback_good, refId: feedbackId, capped: true)', () => {
    it('awards +5 to user who received overall rating >= 4', async () => {
      const recipient = await createStudent(0);
      const reviewer = await createRequester(0);
      const projectId = new mongoose.Types.ObjectId();

      const feedback = await Feedback.create({
        projectId,
        fromUserId: reviewer._id,
        toUserId: recipient._id,
        fromRole: 'requester',
        ratings: { quality: 5, communication: 5, timeliness: 5 },
        overall: 5.0,
        revealAt: new Date(),
        revealedAt: new Date(),
      });

      emit(EVENTS.FEEDBACK_REVEALED, {
        projectId: projectId.toString(),
      });

      await waitFor(async () => (await ledgerService.getBalance(recipient._id)) === 5);

      const balance = await ledgerService.getBalance(recipient._id);
      expect(balance).toBe(5);

      const entry = await CoinLedger.findOne({
        userId: recipient._id,
        reason: 'feedback_good',
        refId: feedback._id.toString(),
      });
      expect(entry).toBeDefined();
      expect(entry.delta).toBe(5);
      expect(entry.meta.capped).toBe(true);
    });

    it('does not award coins to user who received overall rating < 4', async () => {
      const recipient = await createStudent(0);
      const reviewer = await createRequester(0);
      const projectId = new mongoose.Types.ObjectId();

      await Feedback.create({
        projectId,
        fromUserId: reviewer._id,
        toUserId: recipient._id,
        fromRole: 'requester',
        ratings: { quality: 3, communication: 3, timeliness: 3 },
        overall: 3.0,
        revealAt: new Date(),
        revealedAt: new Date(),
      });

      emit(EVENTS.FEEDBACK_REVEALED, {
        projectId: projectId.toString(),
      });

      await new Promise((r) => setTimeout(r, 100));

      const balance = await ledgerService.getBalance(recipient._id);
      expect(balance).toBe(0);

      const count = await CoinLedger.countDocuments({
        userId: recipient._id,
        reason: 'feedback_good',
      });
      expect(count).toBe(0);
    });

    it('feedback.revealed pays exactly once even if emitted twice', async () => {
      const recipient = await createStudent(0);
      const reviewer = await createRequester(0);
      const projectId = new mongoose.Types.ObjectId();

      await Feedback.create({
        projectId,
        fromUserId: reviewer._id,
        toUserId: recipient._id,
        fromRole: 'requester',
        ratings: { quality: 4, communication: 4, timeliness: 4 },
        overall: 4.0,
        revealAt: new Date(),
        revealedAt: new Date(),
      });

      emit(EVENTS.FEEDBACK_REVEALED, { projectId: projectId.toString() });
      await waitFor(async () => (await ledgerService.getBalance(recipient._id)) === 5);

      emit(EVENTS.FEEDBACK_REVEALED, { projectId: projectId.toString() });
      await new Promise((r) => setTimeout(r, 50));

      const balance = await ledgerService.getBalance(recipient._id);
      expect(balance).toBe(5); // Still 5
    });
  });

  describe('4. Daily Cap Enforcement on Capped Earnings', () => {
    it('the daily cap blocks extra capped earnings, while uncapped earnings pass through', async () => {
      const student = await createStudent(0);

      // Pre-fund student to reach the 40 coin daily cap with capped earnings
      // Task 1: 20 coins
      const p1 = new mongoose.Types.ObjectId().toString();
      await ledgerService.earn(student._id, 20, 'task_accepted', p1, {}, { capped: true });

      // Task 2: 20 coins -> total capped today = 40
      const p2 = new mongoose.Types.ObjectId().toString();
      await ledgerService.earn(student._id, 20, 'task_accepted', p2, {}, { capped: true });

      expect(await ledgerService.getBalance(student._id)).toBe(40);

      // Task 3 is accepted (capped: true)
      // Attempting to earn +20 coins capped
      const p3 = new mongoose.Types.ObjectId().toString();
      emit(EVENTS.SUBMISSION_ACCEPTED, {
        studentId: student._id.toString(),
        projectId: p3,
      });

      // Wait until first_task (+15 uncapped) is credited: 40 + 15 = 55
      await waitFor(async () => (await ledgerService.getBalance(student._id)) === 55);

      // Task 3 task_accepted (+20 capped) was BLOCKED by daily cap (0 credited)
      // But first_task (+15 uncapped) is credited once!
      // Total balance: 40 + 15 = 55
      const balance = await ledgerService.getBalance(student._id);
      expect(balance).toBe(55);

      const task3Entry = await CoinLedger.findOne({
        userId: student._id,
        reason: 'task_accepted',
        refId: p3,
      });
      expect(task3Entry).toBeDefined();
      expect(task3Entry.delta).toBe(0); // 0 coins credited due to daily cap!
      expect(task3Entry.meta.skippedAmount).toBe(20);

      // Attempt feedback_good (+5 capped)
      const feedbackId = new mongoose.Types.ObjectId().toString();
      emit(EVENTS.FEEDBACK_REVEALED, {
        feedbackId,
        toUserId: student._id.toString(),
        overall: 5.0,
      });

      // Wait until feedback ledger entry is written
      await waitFor(async () => {
        const entry = await CoinLedger.findOne({
          userId: student._id,
          reason: 'feedback_good',
          refId: feedbackId,
        });
        return Boolean(entry);
      });

      // Feedback coins are also blocked by daily cap
      const balanceAfterFeedback = await ledgerService.getBalance(student._id);
      expect(balanceAfterFeedback).toBe(55);

      const feedbackEntry = await CoinLedger.findOne({
        userId: student._id,
        reason: 'feedback_good',
        refId: feedbackId,
      });
      expect(feedbackEntry).toBeDefined();
      expect(feedbackEntry.delta).toBe(0);
      expect(feedbackEntry.meta.skippedAmount).toBe(5);

      // Now emit profile.completed (+10 uncapped)
      emit(EVENTS.PROFILE_COMPLETED, { userId: student._id.toString() });
      await waitFor(async () => (await ledgerService.getBalance(student._id)) === 65);

      // Uncapped profile completion is exempt and credited in full!
      // 55 + 10 = 65
      expect(await ledgerService.getBalance(student._id)).toBe(65);
    });
  });
});
