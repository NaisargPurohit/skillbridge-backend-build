import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { LlmUsage } from '../../src/models/LlmUsage.js';
import { signToken } from '../../src/services/authService.js';

describe('Integration: GET /api/admin/ai-report', () => {
  let mongoServer;
  let app;
  let modCookie;
  let studentCookie;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    app = createApp();

    const modUser = await User.create({
      name: 'AI Moderator',
      email: 'aimod@campus.edu',
      passwordHash: 'dummyHash123456789012',
      role: 'moderator',
    });
    const modToken = signToken(modUser);
    modCookie = `token=${modToken}`;

    const studentUser = await User.create({
      name: 'AI Student',
      email: 'aistudent@campus.edu',
      passwordHash: 'dummyHash123456789012',
      role: 'student',
    });
    const studentToken = signToken(studentUser);
    studentCookie = `token=${studentToken}`;

    // Seed test LlmUsage telemetry records
    await LlmUsage.deleteMany({});
    await LlmUsage.insertMany([
      {
        task: 'chatbot_faq',
        provider: 'mock',
        model: 'mock-model',
        promptTokens: 120,
        completionTokens: 45,
        latencyMs: 35,
        status: 'success',
        estimatedCostINR: 0.000165,
        userId: studentUser._id,
      },
      {
        task: 'proposal_helper',
        provider: 'mock',
        model: 'mock-model',
        promptTokens: 250,
        completionTokens: 85,
        latencyMs: 90,
        status: 'success',
        estimatedCostINR: 0.000335,
        userId: studentUser._id,
      },
    ]);
  });

  afterAll(async () => {
    await LlmUsage.deleteMany({});
    await User.deleteMany({});
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  test('401 when unauthenticated', async () => {
    const res = await request(app).get('/api/admin/ai-report');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  test('403 when authenticated as student', async () => {
    const res = await request(app)
      .get('/api/admin/ai-report')
      .set('Cookie', studentCookie);
    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });

  test('200 JSON for moderator with totals, period, costProjections and privacy preservation', async () => {
    const res = await request(app)
      .get('/api/admin/ai-report')
      .set('Cookie', modCookie);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveProperty('period');
    expect(res.body.data).toHaveProperty('totals');
    expect(res.body.data.totals.calls).toBe(2);
    expect(res.body.data.totals.totalTokens).toBe(500);
    expect(res.body.data).toHaveProperty('costProjections');
    expect(res.body.data.costProjections).toHaveProperty('users_100');
    expect(res.body.data.costProjections).toHaveProperty('budget_limit_inr', 5000);

    // Assert NO prompt text, email, or user IDs are exposed in the report
    const jsonStr = JSON.stringify(res.body.data);
    expect(jsonStr).not.toContain('aistudent@campus.edu');
    expect(jsonStr).not.toContain('promptText');
    expect(jsonStr).not.toContain('messages');
  });

  test('200 CSV with attachment headers when format=csv requested', async () => {
    const res = await request(app)
      .get('/api/admin/ai-report?format=csv')
      .set('Cookie', modCookie);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain('attachment; filename="ai-report.csv"');
    expect(res.text).toContain('section,metric,value');
    expect(res.text).toContain('totals,total_calls,2');
    expect(res.text).not.toContain('aistudent@campus.edu');
  });
});
