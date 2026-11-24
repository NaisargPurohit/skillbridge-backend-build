import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { config } from '../../src/config/env.js';

describe('Integration: Skill Normalize Endpoint (Prompt A4 / Fix)', () => {
  let mongoServer;
  let app;
  let authCookie;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    app = createApp();

    // Register a valid student user to obtain auth cookie
    const regRes = await request(app)
      .post('/api/auth/register')
      .send({
        email: 'skilltester@skillbridge.edu',
        password: 'Password123!',
        name: 'Skill Tester',
        role: 'student',
      });
    expect(regRes.status).toBe(201);
    authCookie = regRes.headers['set-cookie'];
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  test('unauthenticated request without auth cookie returns 401 UNAUTHORIZED', async () => {
    const res = await request(app)
      .post('/api/skills/normalize')
      .send({ skill: 'react development' });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  test('authenticated request with valid skill returns normalized slug', async () => {
    const res = await request(app)
      .post('/api/skills/normalize')
      .set('Cookie', authCookie)
      .send({ skill: 'react development' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.normalized).toBe('react');
    expect(res.body.data.strategy).toBe('alias');
  });

  test('invalid body (missing skill or skill too long) returns 400 VALIDATION_ERROR', async () => {
    const resEmpty = await request(app)
      .post('/api/skills/normalize')
      .set('Cookie', authCookie)
      .send({ skill: '' });

    expect(resEmpty.status).toBe(400);
    expect(resEmpty.body.error.code).toBe('VALIDATION_ERROR');

    const resTooLong = await request(app)
      .post('/api/skills/normalize')
      .set('Cookie', authCookie)
      .send({ skill: 'a'.repeat(101) });

    expect(resTooLong.status).toBe(400);
    expect(resTooLong.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('exceeding AI rate limit returns 429 RATE_LIMITED in standard envelope', async () => {
    // Register a dedicated user for rate limit testing to isolate state
    const limitRegRes = await request(app)
      .post('/api/auth/register')
      .send({
        email: 'skillratelimit@skillbridge.edu',
        password: 'Password123!',
        name: 'Skill Rate Limiter',
        role: 'student',
      });
    expect(limitRegRes.status).toBe(201);
    const limitCookie = limitRegRes.headers['set-cookie'];

    // Send maxRequests based on configured RATE_LIMIT_AI_MAX (20 in dev, 100 in CI)
    const limit = config.RATE_LIMIT_AI_MAX || 20;
    for (let i = 0; i < limit; i++) {
      const res = await request(app)
        .post('/api/skills/normalize')
        .set('Cookie', limitCookie)
        .send({ skill: 'figma' });
      expect(res.status).toBe(200);
    }

    // Next request beyond configured limit must be rate-limited with 429
    const rateLimitedRes = await request(app)
      .post('/api/skills/normalize')
      .set('Cookie', limitCookie)
      .send({ skill: 'figma' });

    expect(rateLimitedRes.status).toBe(429);
    expect(rateLimitedRes.body.success).toBe(false);
    expect(rateLimitedRes.body.error.code).toBe('RATE_LIMITED');
  });
});
