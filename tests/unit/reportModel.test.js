import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Report } from '../../src/models/Report.js';

describe('Unit: Report Model Schema and Constraints (models/Report.js)', () => {
  let mongoServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await mongoose.connect(uri);
    await Report.init();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await Report.deleteMany({});
  });

  test('requires reporterId, targetType, targetId, reason', async () => {
    const report = new Report({});
    let err;
    try {
      await report.validate();
    } catch (e) {
      err = e;
    }

    expect(err).toBeDefined();
    expect(err.errors.reporterId).toBeDefined();
    expect(err.errors.targetType).toBeDefined();
    expect(err.errors.targetId).toBeDefined();
    expect(err.errors.reason).toBeDefined();
  });

  test('rejects invalid targetType or reason enum values', async () => {
    const report = new Report({
      reporterId: new mongoose.Types.ObjectId(),
      targetType: 'forbidden_target',
      targetId: new mongoose.Types.ObjectId(),
      reason: 'forbidden_reason',
    });

    let err;
    try {
      await report.validate();
    } catch (e) {
      err = e;
    }

    expect(err).toBeDefined();
    expect(err.errors.targetType).toBeDefined();
    expect(err.errors.reason).toBeDefined();
  });

  test('validates details maximum length of 500 characters', async () => {
    const report = new Report({
      reporterId: new mongoose.Types.ObjectId(),
      targetType: 'project',
      targetId: new mongoose.Types.ObjectId(),
      reason: 'spam',
      details: 'a'.repeat(501),
    });

    let err;
    try {
      await report.validate();
    } catch (e) {
      err = e;
    }

    expect(err).toBeDefined();
    expect(err.errors.details).toBeDefined();
  });

  test('defaults status to open and createdAt to now', async () => {
    const report = await Report.create({
      reporterId: new mongoose.Types.ObjectId(),
      targetType: 'project',
      targetId: new mongoose.Types.ObjectId(),
      reason: 'spam',
      details: 'Valid details within limit',
    });

    expect(report.status).toBe('open');
    expect(report.createdAt).toBeInstanceOf(Date);
    expect(report.actionBy).toBeNull();
    expect(report.actionNote).toBeNull();
  });

  test('enforces unique index on (reporterId, targetType, targetId) for open reports', async () => {
    const reporterId = new mongoose.Types.ObjectId();
    const targetId = new mongoose.Types.ObjectId();

    await Report.create({
      reporterId,
      targetType: 'project',
      targetId,
      reason: 'spam',
      status: 'open',
    });

    let err;
    try {
      await Report.create({
        reporterId,
        targetType: 'project',
        targetId,
        reason: 'misleading',
        status: 'open',
      });
    } catch (e) {
      err = e;
    }

    expect(err).toBeDefined();
    expect(err.code).toBe(11000);
  });
});
