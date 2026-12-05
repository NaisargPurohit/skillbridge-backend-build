import request from 'supertest';
import express from 'express';
import { createApp } from '../../src/app.js';
import { getAuthCookieOptions, parseDurationToMs } from '../../src/utils/cookies.js';
import {
  createGlobalLimiter,
  authLimiter,
  aiLimiter,
} from '../../src/middleware/rateLimit.js';
import {
  createCorsMiddleware,
  applySecurityMiddleware,
} from '../../src/middleware/security.js';

describe('Integration: Security Baseline Middleware', () => {
  let app;

  beforeAll(() => {
    app = createApp();
  });

  describe('Helmet HTTP Security Headers', () => {
    test('responses carry helmet security headers and lack x-powered-by', async () => {
      const res = await request(app).get('/api/health');

      expect(res.status).toBe(200);
      // Helmet headers
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
      expect(res.headers['x-download-options']).toBe('noopen');
      expect(res.headers['x-permitted-cross-domain-policies']).toBe('none');
      // x-powered-by must be stripped
      expect(res.headers['x-powered-by']).toBeUndefined();
    });
  });

  describe('CORS Allowlist Enforcement', () => {
    test('request from an allowed origin succeeds with appropriate CORS headers', async () => {
      const res = await request(app)
        .get('/api/health')
        .set('Origin', 'http://localhost:3000');

      expect(res.status).toBe(200);
      expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
      expect(res.headers['access-control-allow-credentials']).toBe('true');
    });

    test('request from a disallowed origin is blocked by CORS error handler', async () => {
      const res = await request(app)
        .get('/api/health')
        .set('Origin', 'https://malicious-site.com');

      expect(res.status).toBe(403);
      expect(res.body).toEqual({
        success: false,
        error: {
          code: 'FORBIDDEN',
          message: 'Origin https://malicious-site.com not allowed by CORS',
        },
      });
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });

    test('isolated CORS middleware rejects disallowed origin without wildcard', async () => {
      const testApp = express();
      testApp.use(createCorsMiddleware('http://allowed.com,http://second.com'));
      testApp.get('/test', (req, res) => res.json({ ok: true }));
      // eslint-disable-next-line no-unused-vars
      testApp.use((err, req, res, next) => {
        res.status(403).json({ error: err.message });
      });

      const allowedRes = await request(testApp)
        .get('/test')
        .set('Origin', 'http://second.com');
      expect(allowedRes.status).toBe(200);
      expect(allowedRes.headers['access-control-allow-origin']).toBe('http://second.com');

      const rejectedRes = await request(testApp)
        .get('/test')
        .set('Origin', 'http://evil.com');
      expect(rejectedRes.status).toBe(403);
    });

    test('CORS preflight allows Idempotency-Key header for allowed origin', async () => {
      const res = await request(app)
        .options('/api/premium/purchase')
        .set('Origin', 'http://localhost:3000')
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'Idempotency-Key, Content-Type');

      expect(res.status).toBe(204);
      expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
      expect(res.headers['access-control-allow-headers']).toMatch(/Idempotency-Key/i);
    });
  });

  describe('MongoDB Query Injection Sanitization', () => {
    test('a body containing a key starting with $ or containing . is sanitized', async () => {
      const testApp = express();
      testApp.use(express.json());
      applySecurityMiddleware(testApp);
      testApp.post('/api/sanitize-test', (req, res) => {
        res.json({ success: true, body: req.body });
      });

      const res = await request(testApp)
        .post('/api/sanitize-test')
        .send({
          $gt: '',
          username: 'student123',
          'profile.role': 'admin',
          nested: {
            $where: 'sleep(1000)',
            safeKey: 'cleanValue',
          },
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      // MongoSanitize replaces $ and . with _
      expect(res.body.body).not.toHaveProperty('$gt');
      expect(res.body.body).toHaveProperty('_gt');
      expect(res.body.body.username).toBe('student123');
      expect(res.body.body.nested).not.toHaveProperty('$where');
      expect(res.body.body.nested).toHaveProperty('_where');
      expect(res.body.body.nested.safeKey).toBe('cleanValue');
    });
  });

  describe('Rate Limiting', () => {
    test('global limiter returns 429 in standard error envelope after exceeding limit', async () => {
      const testApp = express();
      // Use tiny limit of 2 requests
      const miniLimiter = createGlobalLimiter({
        limit: 2,
        windowMs: 60 * 1000,
      });

      testApp.use('/api', miniLimiter);
      testApp.get('/api/test', (req, res) => res.json({ success: true }));

      const res1 = await request(testApp).get('/api/test');
      expect(res1.status).toBe(200);

      const res2 = await request(testApp).get('/api/test');
      expect(res2.status).toBe(200);

      const res3 = await request(testApp).get('/api/test');
      expect(res3.status).toBe(429);
      expect(res3.body).toEqual({
        success: false,
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests to the API, please try again later.',
        },
      });
    });

    test('authLimiter limits requests and returns RATE_LIMITED code', async () => {
      const testApp = express();
      const miniAuthLimiter = authLimiter({
        limit: 2,
        windowMs: 60 * 1000,
      });

      testApp.post('/api/auth/login', miniAuthLimiter, (req, res) => {
        res.json({ success: true });
      });

      await request(testApp).post('/api/auth/login');
      await request(testApp).post('/api/auth/login');
      const res = await request(testApp).post('/api/auth/login');

      expect(res.status).toBe(429);
      expect(res.body.error.code).toBe('RATE_LIMITED');
      expect(res.body.error.message).toMatch(/Too many authentication attempts/);
    });

    test('aiLimiter keys by user ID when authenticated and IP otherwise', async () => {
      const testApp = express();
      const miniAiLimiter = aiLimiter({
        limit: 1,
        windowMs: 60 * 1000,
      });

      testApp.post('/api/ai/match', (req, res, next) => {
        if (req.headers['x-user-id']) {
          req.user = { id: req.headers['x-user-id'] };
        }
        next();
      }, miniAiLimiter, (req, res) => {
        res.json({ success: true });
      });

      // User 1 first request succeeds
      const resUser1First = await request(testApp)
        .post('/api/ai/match')
        .set('x-user-id', 'user_1');
      expect(resUser1First.status).toBe(200);

      // User 1 second request fails
      const resUser1Second = await request(testApp)
        .post('/api/ai/match')
        .set('x-user-id', 'user_1');
      expect(resUser1Second.status).toBe(429);

      // User 2 first request succeeds despite User 1 being rate-limited
      const resUser2First = await request(testApp)
        .post('/api/ai/match')
        .set('x-user-id', 'user_2');
      expect(resUser2First.status).toBe(200);
    });
  });

  describe('Auth Cookie Options Utility (utils/cookies.js)', () => {
    test('returns correct cookie options in development', () => {
      const originalEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'development';

      const options = getAuthCookieOptions();
      expect(options.httpOnly).toBe(true);
      expect(options.secure).toBe(false);
      expect(options.sameSite).toBe('lax');
      expect(options.maxAge).toBe(7 * 24 * 60 * 60 * 1000);

      process.env.NODE_ENV = originalEnv;
    });

    test('returns secure: true in production', () => {
      const originalEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';

      const options = getAuthCookieOptions();
      expect(options.httpOnly).toBe(true);
      expect(options.secure).toBe(true);
      expect(['none', 'strict', 'lax']).toContain(options.sameSite);

      process.env.NODE_ENV = originalEnv;
    });

    test('parseDurationToMs handles various duration formats correctly', () => {
      expect(parseDurationToMs('7d')).toBe(7 * 24 * 60 * 60 * 1000);
      expect(parseDurationToMs('1d')).toBe(24 * 60 * 60 * 1000);
      expect(parseDurationToMs('24h')).toBe(24 * 60 * 60 * 1000);
      expect(parseDurationToMs('60m')).toBe(60 * 60 * 1000);
      expect(parseDurationToMs('3600s')).toBe(3600 * 1000);
      expect(parseDurationToMs(5000)).toBe(5000);
      expect(parseDurationToMs('invalid')).toBe(7 * 24 * 60 * 60 * 1000);
    });
  });
});
