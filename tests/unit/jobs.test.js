import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { JobRun } from '../../src/models/JobRun.js';
import {
  computeJobKey,
  getIstHour,
  runOnce,
  startJobs,
  stopJobs,
  JOBS_REGISTRY,
} from '../../src/jobs/index.js';

describe('Unit: Scheduled Jobs Framework (src/jobs/index.js)', () => {
  let mongoServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    await JobRun.init();
  });

  afterAll(async () => {
    stopJobs();
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    stopJobs();
    await JobRun.deleteMany({});
  });

  describe('1. Deduplication Keys & Timezone Formatter', () => {
    test('getIstHour formats hour in Asia/Kolkata timezone (2-digit 00-23)', () => {
      // 2026-11-03T10:00:00.000Z is 15:30:00 in IST (+05:30)
      const d = new Date('2026-11-03T10:00:00.000Z');
      expect(getIstHour(d)).toBe('15');
    });

    test('computeJobKey produces deterministic keys by job type and schedule', () => {
      const d = new Date('2026-11-03T10:00:00.000Z');

      // feedbackReveal: hourly key with IST date and hour
      expect(computeJobKey('feedbackReveal', d)).toBe('2026-11-03-H15');

      // deadlineReminders: daily key in IST
      expect(computeJobKey('deadlineReminders', d)).toBe('2026-11-03');

      // ghostCheck: daily key in IST
      expect(computeJobKey('ghostCheck', d)).toBe('2026-11-03');

      // draftCleanup: weekly key in IST
      expect(computeJobKey('draftCleanup', d)).toBe('2026-W45');
    });
  });

  describe('2. Job Execution, Deduplication & Error Resilience', () => {
    test('runOnce executes handler, writes start & result to JobRun', async () => {
      const clockNow = new Date('2026-11-03T10:00:00.000Z');
      const res = await runOnce('draftCleanup', clockNow, { key: 'test-key-1' });

      expect(res.success).toBe(true);
      expect(res.name).toBe('draftCleanup');
      expect(res.key).toBe('test-key-1');
      expect(res.result).toBeDefined();

      const runInDb = await JobRun.findOne({ name: 'draftCleanup', key: 'test-key-1' });
      expect(runInDb).not.toBeNull();
      expect(runInDb.error).toBeNull();
      expect(runInDb.result).toEqual(res.result);
    });

    test('running the same job twice for the same key does nothing the second time (1 row in db)', async () => {
      const clockNow = new Date('2026-11-03T10:00:00.000Z');
      const firstRun = await runOnce('ghostCheck', clockNow, { key: 'test-key-repeat' });
      expect(firstRun.success).toBe(true);

      const secondRun = await runOnce('ghostCheck', clockNow, { key: 'test-key-repeat' });
      expect(secondRun.skipped).toBe(true);
      expect(secondRun.reason).toBe('ALREADY_RUN');

      const count = await JobRun.countDocuments({ name: 'ghostCheck', key: 'test-key-repeat' });
      expect(count).toBe(1);
    });

    test('a failing job writes error to JobRun and does not crash the process', async () => {
      // Temporarily inject a failing handler
      const originalHandler = JOBS_REGISTRY.draftCleanup.handler;
      JOBS_REGISTRY.draftCleanup.handler = async () => {
        throw new Error('Simulated database connection failure');
      };

      try {
        const clockNow = new Date('2026-11-03T10:00:00.000Z');
        const res = await runOnce('draftCleanup', clockNow, { key: 'test-key-fail' });

        expect(res.success).toBe(false);
        expect(res.error).toBe('Simulated database connection failure');

        const failedDoc = await JobRun.findOne({ name: 'draftCleanup', key: 'test-key-fail' });
        expect(failedDoc).not.toBeNull();
        expect(failedDoc.error).toBe('Simulated database connection failure');
        expect(failedDoc.result).toBeNull();
      } finally {
        JOBS_REGISTRY.draftCleanup.handler = originalHandler;
      }
    });

    test('unknown job returns failure without throwing', async () => {
      const res = await runOnce('nonExistentJob');
      expect(res.success).toBe(false);
      expect(res.error).toContain('Unknown job');
    });
  });

  describe('3. startJobs and ENABLE_JOBS Control', () => {
    test('startJobs returns empty array when ENABLE_JOBS is false', () => {
      const tasks = startJobs({ enableJobs: false });
      expect(tasks).toEqual([]);
    });

    test('startJobs registers 4 cron tasks when ENABLE_JOBS is true', () => {
      const tasks = startJobs({ enableJobs: true });
      expect(tasks).toHaveLength(4);
      stopJobs();
    });
  });
});
