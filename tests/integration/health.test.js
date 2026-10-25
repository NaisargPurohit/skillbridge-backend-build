import request from 'supertest';
import { createApp } from '../../src/app.js';

describe('Integration: Health and Base Routing', () => {
  let app;

  beforeAll(() => {
    app = createApp();
  });

  test('health returns 200 with db state in standard envelope', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('success', true);
    expect(res.body).toHaveProperty('data');
    expect(res.body.data).toHaveProperty('status', 'ok');
    expect(typeof res.body.data.uptime).toBe('number');
    expect(typeof res.body.data.db).toBe('string');
  });

  test('unknown route gives 404 in the envelope', async () => {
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
