import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';

describe('Integration: Health and Base Routing', () => {
  let app;
  let mongoServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await mongoose.connect(uri);
    app = createApp();
  });

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  test('GET /api/health returns 200 with db state and uptime in standard envelope', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('success', true);
    expect(res.body).toHaveProperty('data');
    expect(res.body.data).toHaveProperty('status', 'ok');
    expect(typeof res.body.data.uptime).toBe('number');
    expect(res.body.data.db).toBe('connected');
  });

  test('GET /api/health/ready returns 200 with db ping, job status, and LLM provider when DB connected', async () => {
    const res = await request(app).get('/api/health/ready');

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('success', true);
    expect(res.body.data).toHaveProperty('status', 'ready');
    expect(typeof res.body.data.uptime).toBe('number');

    // Database check
    expect(res.body.data.database).toHaveProperty('status', 'connected');
    expect(typeof res.body.data.database.pingMs).toBe('number');
    expect(res.body.data.database.pingMs).toBeGreaterThanOrEqual(0);

    // Jobs check (placeholder until Prompt 18)
    expect(res.body.data.jobs).toEqual({ status: 'not configured' });

    // LLM check
    expect(res.body.data.llm).toHaveProperty('provider');
    expect(res.body.data.llm).toHaveProperty('mode');
  });

  test('GET /api/health/ready returns 503 SERVICE_UNAVAILABLE when database is disconnected', async () => {
    // Temporarily disconnect mongoose
    await mongoose.disconnect();

    const res = await request(app).get('/api/health/ready');

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toHaveProperty('code', 'SERVICE_UNAVAILABLE');
    expect(res.body.error.details.database.status).toBe('disconnected');
    expect(res.body.error.details.jobs).toEqual({ status: 'not configured' });

    // Reconnect for remaining tests
    const uri = mongoServer.getUri();
    await mongoose.connect(uri);
  });

  test('unknown route gives 404 in the standard error envelope', async () => {
    const res = await request(app).get('/api/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'Route GET /api/does-not-exist not found',
      },
    });
  });

  test('response includes x-request-id header', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-request-id']).toBeDefined();
    expect(res.headers['x-request-id'].length).toBeGreaterThan(0);
  });
});
