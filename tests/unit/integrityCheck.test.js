import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import {
  runChecks,
  fixCoinBalances,
  checkReferentialIntegrity,
  checkProjectAssignment,
  checkAcceptanceAndClosure,
  checkCoinsIntegrity,
  checkEntityExistence,
  checkFeedbackInvariants,
  checkActivityInvariants,
  checkTTLIndexes
} from '../../scripts/integrityCheck.mjs';
import { User } from '../../src/models/User.js';
import { Project } from '../../src/models/Project.js';
import { Application } from '../../src/models/Application.js';
import { Feedback } from '../../src/models/Feedback.js';
import { CoinLedger } from '../../src/models/CoinLedger.js';
import { ActivityDay } from '../../src/models/ActivityDay.js';

describe('Unit: Data Integrity Checker (scripts/integrityCheck.mjs)', () => {
  let mongod;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongod.stop();
  });

  beforeEach(async () => {
    const collections = mongoose.connection.collections;
    for (const key in collections) {
      await collections[key].deleteMany({});
    }
  });

  it('detects referential integrity violations (dangling Application)', async () => {
    const fakeStudentId = new mongoose.Types.ObjectId();
    const fakeProjectId = new mongoose.Types.ObjectId();

    await Application.create({
      projectId: fakeProjectId,
      studentId: fakeStudentId,
      note: 'Dangling application test',
      status: 'applied'
    });

    const res = await checkReferentialIntegrity();
    expect(res.count).toBeGreaterThan(0);
    expect(res.sampleIds.some((s) => s.startsWith('App:'))).toBe(true);
  });

  it('detects project assignment invariant violations (Assigned project without assignedTo)', async () => {
    const fakeOrgId = new mongoose.Types.ObjectId();
    const fakeReqId = new mongoose.Types.ObjectId();

    await Project.create({
      orgId: fakeOrgId,
      createdBy: fakeReqId,
      status: 'Assigned',
      assignedTo: null,
      scopeCard: { title: 'Broken Assignment Task' }
    });

    const res = await checkProjectAssignment();
    expect(res.count).toBeGreaterThan(0);
    expect(res.sampleIds.some((s) => s.startsWith('ProjectMissingAssignedTo:'))).toBe(true);
  });

  it('detects acceptance without submission (Accepted project without accepted submission)', async () => {
    const fakeOrgId = new mongoose.Types.ObjectId();
    const fakeReqId = new mongoose.Types.ObjectId();
    const fakeStudentId = new mongoose.Types.ObjectId();

    await Project.create({
      orgId: fakeOrgId,
      createdBy: fakeReqId,
      assignedTo: fakeStudentId,
      status: 'Accepted',
      acceptedAt: new Date(),
      scopeCard: { title: 'Accepted Without Submission Task' }
    });

    const res = await checkAcceptanceAndClosure();
    expect(res.count).toBeGreaterThan(0);
    expect(res.sampleIds.some((s) => s.startsWith('ProjectAcceptedWithoutSubmissionOrDate:'))).toBe(true);
  });

  it('detects coin ledger parity violation and repairs it via --fix', async () => {
    const student = await User.create({
      name: 'Coin Parity Test Student',
      email: 'parity@sample.test',
      role: 'student',
      passwordHash: 'dummyHashForTesting',
      coinBalance: 50 // Injected wrong balance
    });

    // Ledger only has 100 bonus
    await CoinLedger.create({
      userId: student._id,
      delta: 100,
      type: 'earn',
      reason: 'signup_bonus',
      refId: student._id.toString(),
      balanceAfter: 100
    });

    const checkBefore = await checkCoinsIntegrity();
    expect(checkBefore.count).toBeGreaterThan(0);
    expect(checkBefore.sampleIds.some((s) => s.startsWith('UserBalanceMismatch:'))).toBe(true);

    // Apply safe fix
    const fixResult = await fixCoinBalances({ dryRun: false, yes: true });
    expect(fixResult.repaired).toBe(1);

    const updatedUser = await User.findById(student._id);
    expect(updatedUser.coinBalance).toBe(100);

    const checkAfter = await checkCoinsIntegrity();
    expect(checkAfter.count).toBe(0);
  });

  it('detects student missing StudentProfile', async () => {
    await User.create({
      name: 'No Profile Student',
      email: 'noprofile@sample.test',
      role: 'student',
      passwordHash: 'dummyHashForTesting'
    });

    const res = await checkEntityExistence();
    expect(res.count).toBeGreaterThan(0);
    expect(res.sampleIds.some((s) => s.startsWith('StudentMissingProfile:'))).toBe(true);
  });

  it('detects duplicate feedback from same author on same project', async () => {
    const fakeProjectId = new mongoose.Types.ObjectId();
    const fakeFrom = new mongoose.Types.ObjectId();
    const fakeTo = new mongoose.Types.ObjectId();

    await mongoose.connection.collection('feedbacks').dropIndexes().catch(() => {});

    await Feedback.create({
      projectId: fakeProjectId,
      fromUserId: fakeFrom,
      toUserId: fakeTo,
      fromRole: 'student',
      ratings: { clarity: 5, responsiveness: 5, fairness: 5 },
      overall: 5,
      revealAt: new Date()
    });

    // Directly insert duplicate via collection bypassing unique index
    await mongoose.connection.collection('feedbacks').insertOne({
      projectId: fakeProjectId,
      fromUserId: fakeFrom,
      toUserId: fakeTo,
      fromRole: 'student',
      ratings: { clarity: 4, responsiveness: 4, fairness: 4 },
      overall: 4,
      revealAt: new Date()
    });

    const res = await checkFeedbackInvariants();
    expect(res.count).toBeGreaterThan(0);
    expect(res.sampleIds.some((s) => s.startsWith('DuplicateFeedbackAuthor:'))).toBe(true);
  });

  it('detects duplicate ActivityDay records for same user and date', async () => {
    const fakeUserId = new mongoose.Types.ObjectId();
    const date = '2026-11-23';

    await mongoose.connection.collection('activitydays').dropIndexes().catch(() => {});

    await ActivityDay.create({ userId: fakeUserId, date, count: 1 });
    await mongoose.connection.collection('activitydays').insertOne({
      userId: fakeUserId,
      date,
      count: 2
    });

    const res = await checkActivityInvariants();
    expect(res.count).toBeGreaterThan(0);
    expect(res.sampleIds.some((s) => s.startsWith('DuplicateActivityDay:'))).toBe(true);
  });

  it('verifies that TTL indexes match retention configuration', async () => {
    const res = await checkTTLIndexes();
    expect(res.count).toBe(0);
  });

  it('clean database returns zero errors on runChecks', async () => {
    const res = await runChecks();
    expect(res.clean).toBe(true);
    expect(res.errorCount).toBe(0);
  });
});
