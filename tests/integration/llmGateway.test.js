import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { LlmUsage } from '../../src/models/LlmUsage.js';
import { signToken } from '../../src/services/authService.js';

describe('Integration: Admin LLM Usage Monitoring Endpoint', () => {
  let mongoReplSet;
  let app;
  let testStudent;
  let studentToken;
  let testRequester;
  let requesterToken;
  let testModerator;
  let moderatorToken;

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(mongoReplSet.getUri());
    await User.init();
    await LlmUsage.init();

    app = createApp();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoReplSet.stop();
  });

  beforeEach(async () => {
    await User.deleteMany({});
    await LlmUsage.deleteMany({});

    testStudent = await User.create({
      name: 'Test Student',
      email: 'student.ai@test.edu',
      passwordHash: 'dummyhash1234567890',
      role: 'student',
    });
    studentToken = signToken(testStudent);

    testRequester = await User.create({
      name: 'Test Requester',
      email: 'requester.ai@test.edu',
      passwordHash: 'dummyhash1234567890',
      role: 'requester',
    });
    requesterToken = signToken(testRequester);

    testModerator = await User.create({
      name: 'Test Moderator',
      email: 'mod.ai@test.edu',
      passwordHash: 'dummyhash1234567890',
      role: 'moderator',
    });
    moderatorToken = signToken(testModerator);

    // Seed mock usage records
    await LlmUsage.insertMany([
      {
        userId: testStudent._id,
        task: 'explainable_match',
        provider: 'mock',
        model: 'mock-model',
        promptTokens: 100,
        completionTokens: 50,
        estimatedCostINR: 0.00015,
        status: 'success',
        cached: false,
        createdAt: new Date('2026-11-10T10:00:00.000Z'),
      },
      {
        userId: testStudent._id,
        task: 'explainable_match',
        provider: 'mock',
        model: 'mock-model',
        promptTokens: 100,
        completionTokens: 50,
        estimatedCostINR: 0,
        status: 'cached',
        cached: true,
        createdAt: new Date('2026-11-10T11:00:00.000Z'),
      },
      {
        userId: null,
        task: 'faq',
        provider: 'mock',
        model: 'mock-model',
        promptTokens: 0,
        completionTokens: 0,
        estimatedCostINR: 0,
        status: 'failure',
        cached: false,
        errorMessage: 'Simulated failure',
        createdAt: new Date('2026-11-11T12:00:00.000Z'),
      },
    ]);
  });

  describe('GET /api/admin/llm-usage Role & Auth Restrictions', () => {
    it('returns 401 when unauthenticated', async () => {
      const res = await request(app).get('/api/admin/llm-usage');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('returns 403 when called by student', async () => {
      const res = await request(app)
        .get('/api/admin/llm-usage')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('returns 403 when called by requester', async () => {
      const res = await request(app)
        .get('/api/admin/llm-usage')
        .set('Authorization', `Bearer ${requesterToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('GET /api/admin/llm-usage Moderator Access & Aggregates', () => {
    it('returns platform-wide metrics, tokens, failure rates, and breakdowns for moderator', async () => {
      const res = await request(app)
        .get('/api/admin/llm-usage')
        .set('Authorization', `Bearer ${moderatorToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const { data } = res.body;
      expect(data.calls).toBe(3);
      expect(data.tokens).toEqual({
        promptTokens: 200,
        completionTokens: 100,
        totalTokens: 300,
      });
      expect(data.estimatedCost).toBeCloseTo(0.00015, 5);
      expect(data.failureRate).toBeCloseTo(1 / 3, 3);
      expect(data.fallbackRate).toBeCloseTo(1 / 3, 3); // 1 cached out of 3

      expect(data.byDay).toBeInstanceOf(Array);
      expect(data.byDay.length).toBeGreaterThanOrEqual(1);

      expect(data.byTask).toBeInstanceOf(Array);
      expect(data.byTask).toHaveLength(2); // explainable_match & faq
      const taskNames = data.byTask.map((t) => t.task);
      expect(taskNames).toContain('explainable_match');
      expect(taskNames).toContain('faq');
    });

    it('filters usage records by ?from and ?to dates', async () => {
      const res = await request(app)
        .get('/api/admin/llm-usage')
        .query({
          from: '2026-11-11T00:00:00.000Z',
          to: '2026-11-12T00:00:00.000Z',
        })
        .set('Authorization', `Bearer ${moderatorToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.calls).toBe(1);
      expect(res.body.data.byTask).toHaveLength(1);
      expect(res.body.data.byTask[0].task).toBe('faq');
    });

    it('rejects invalid query date format with 400 VALIDATION_ERROR', async () => {
      const res = await request(app)
        .get('/api/admin/llm-usage')
        .query({
          from: 'invalid-date-format',
        })
        .set('Authorization', `Bearer ${moderatorToken}`);

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });
  });
});
