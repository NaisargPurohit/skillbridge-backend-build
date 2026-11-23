import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { LlmUsage } from '../../src/models/LlmUsage.js';
import { generateAiReportData, toCsv } from '../../scripts/aiReport.mjs';

let mongod;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

describe('Unit: AI Cost and Quality Report (Prompt A6)', () => {
  beforeEach(async () => {
    await LlmUsage.deleteMany({});
  });

  test('aggregates token totals, costs, latencies, and cache hits accurately', async () => {
    await LlmUsage.insertMany([
      {
        task: 'chatbot_faq',
        provider: 'mock',
        model: 'mock-model',
        promptTokens: 100,
        completionTokens: 50,
        latencyMs: 40,
        status: 'success',
        cached: false,
        estimatedCostINR: 0.00015,
      },
      {
        task: 'chatbot_faq',
        provider: 'mock',
        model: 'mock-model',
        promptTokens: 100,
        completionTokens: 50,
        latencyMs: 10,
        status: 'cached',
        cached: true,
        estimatedCostINR: 0,
      },
      {
        task: 'proposal_helper',
        provider: 'mock',
        model: 'mock-model',
        promptTokens: 200,
        completionTokens: 80,
        latencyMs: 120,
        status: 'failure',
        cached: false,
        estimatedCostINR: 0,
      },
    ]);

    const report = await generateAiReportData();

    expect(report.totals.calls).toBe(3);
    expect(report.totals.promptTokens).toBe(400);
    expect(report.totals.completionTokens).toBe(180);
    expect(report.totals.totalTokens).toBe(580);
    expect(report.totals.costINR).toBeCloseTo(0.00015, 4);
    expect(report.totals.cacheHitRate).toBeCloseTo(0.3333, 2);
    expect(report.totals.failureRate).toBeCloseTo(0.3333, 2);

    expect(report.byFeature).toHaveProperty('chatbot_faq');
    expect(report.byFeature).toHaveProperty('proposal_helper');
    expect(report.byFeature.chatbot_faq.calls).toBe(2);
    expect(report.byFeature.proposal_helper.calls).toBe(1);

    expect(report.costProjections).toHaveProperty('users_100');
    expect(report.costProjections).toHaveProperty('users_500');
    expect(report.costProjections).toHaveProperty('users_1000');
  });

  test('toCsv formats telemetry correctly into CSV format', async () => {
    const sampleData = {
      totals: { calls: 10, totalTokens: 1500, costINR: 0.005, cacheHitRate: 0.2 },
      latency: { p50: 45, p95: 120 },
      costProjections: { users_100: 0.75, users_500: 3.75, users_1000: 7.5 },
    };

    const csv = toCsv(sampleData);
    expect(csv).toContain('section,metric,value');
    expect(csv).toContain('totals,total_calls,10');
    expect(csv).toContain('latency,p50_ms,45');
    expect(csv).toContain('projections,monthly_1000_users_inr,7.5');
  });
});
