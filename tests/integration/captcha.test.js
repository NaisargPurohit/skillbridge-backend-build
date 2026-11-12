import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { ResetToken } from '../../src/models/ResetToken.js';
import { EmailLog } from '../../src/models/EmailLog.js';
import { registerListeners } from '../../src/services/listeners/index.js';

describe('Integration: CAPTCHA Verification Middleware (middleware/verifyCaptcha.js)', () => {
  let mongoReplSet;
  let app;
  let originalFetch;
  let originalCaptchaProvider;
  let originalNodeEnv;

  beforeAll(async () => {
    originalFetch = global.fetch;
    originalCaptchaProvider = process.env.CAPTCHA_PROVIDER;
    originalNodeEnv = process.env.NODE_ENV;

    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(mongoReplSet.getUri());

    await User.init();
    await ResetToken.init();
    await EmailLog.init();

    app = createApp();
    registerListeners();
  });

  afterAll(async () => {
    global.fetch = originalFetch;
    process.env.CAPTCHA_PROVIDER = originalCaptchaProvider;
    process.env.NODE_ENV = originalNodeEnv;

    await mongoose.disconnect();
    await mongoReplSet.stop();
  });

  beforeEach(async () => {
    process.env.CAPTCHA_PROVIDER = 'off';
    process.env.NODE_ENV = 'test';
    global.fetch = originalFetch;
  });

  describe('1. Pass-through when CAPTCHA_PROVIDER is off', () => {
    it('allows registration without captchaToken when provider is off', async () => {
      process.env.CAPTCHA_PROVIDER = 'off';

      const res = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Open Student',
          email: 'open.student@univ.edu',
          password: 'Password123!',
          role: 'student',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.email).toBe('open.student@univ.edu');
    });

    it('allows forgot-password without captchaToken when provider is off', async () => {
      process.env.CAPTCHA_PROVIDER = 'off';

      const res = await request(app)
        .post('/api/auth/forgot-password')
        .send({
          email: 'open.student@univ.edu',
        });

      expect(res.status).toBe(202);
      expect(res.body.success).toBe(true);
    });
  });

  describe('2. Missing CAPTCHA Token', () => {
    it('returns 400 CAPTCHA_FAILED when captchaToken is missing on register (turnstile)', async () => {
      process.env.CAPTCHA_PROVIDER = 'turnstile';

      const res = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Blocked Bot',
          email: 'bot@univ.edu',
          password: 'Password123!',
          role: 'student',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('CAPTCHA_FAILED');
      expect(res.body.error.message).toContain('captchaToken is required');
    });

    it('returns 400 CAPTCHA_FAILED when captchaToken is missing on forgot-password (recaptcha)', async () => {
      process.env.CAPTCHA_PROVIDER = 'recaptcha';

      const res = await request(app)
        .post('/api/auth/forgot-password')
        .send({
          email: 'anyone@univ.edu',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('CAPTCHA_FAILED');
      expect(res.body.error.message).toContain('captchaToken is required');
    });
  });

  describe('3. Success Path (Mock Fetch)', () => {
    it('verifies successfully with Cloudflare Turnstile when provider returns success: true', async () => {
      process.env.CAPTCHA_PROVIDER = 'turnstile';
      process.env.CAPTCHA_SECRET = 'cf_secret_key_123';

      let calledUrl = null;
      let calledBody = null;

      global.fetch = async (url, options) => {
        calledUrl = url;
        calledBody = options?.body;
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true }),
        };
      };

      const res = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Human Student',
          email: 'human.student@univ.edu',
          password: 'Password123!',
          role: 'student',
          captchaToken: 'valid_turnstile_token_xyz',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);

      expect(calledUrl).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
      expect(calledBody).toContain('secret=cf_secret_key_123');
      expect(calledBody).toContain('response=valid_turnstile_token_xyz');
    });

    it('verifies successfully with Google reCAPTCHA when provider returns success: true', async () => {
      process.env.CAPTCHA_PROVIDER = 'recaptcha';
      process.env.CAPTCHA_SECRET = 'google_secret_key_456';

      let calledUrl = null;

      global.fetch = async (url) => {
        calledUrl = url;
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true }),
        };
      };

      const res = await request(app)
        .post('/api/auth/forgot-password')
        .send({
          email: 'human.student@univ.edu',
          captchaToken: 'valid_recaptcha_token_abc',
        });

      expect(res.status).toBe(202);
      expect(res.body.success).toBe(true);
      expect(calledUrl).toBe('https://www.google.com/recaptcha/api/siteverify');
    });
  });

  describe('4. Failure Path (Mock Fetch)', () => {
    it('returns 400 CAPTCHA_FAILED when provider returns success: false', async () => {
      process.env.CAPTCHA_PROVIDER = 'turnstile';

      global.fetch = async () => {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: false,
            'error-codes': ['invalid-input-response'],
          }),
        };
      };

      const res = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Rejected Bot',
          email: 'bot2@univ.edu',
          password: 'Password123!',
          role: 'student',
          captchaToken: 'invalid_token_sample',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('CAPTCHA_FAILED');
      expect(res.body.error.message).toContain('invalid token');
    });
  });

  describe('5. Provider Timeout & Outage Fails Closed in Production Mode', () => {
    it('fails closed (returns 400 CAPTCHA_FAILED) when provider times out in production', async () => {
      process.env.CAPTCHA_PROVIDER = 'turnstile';
      process.env.NODE_ENV = 'production';

      global.fetch = async () => {
        const error = new Error('The operation was aborted due to timeout');
        error.name = 'TimeoutError';
        throw error;
      };

      const res = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Test Student',
          email: 'test.timeout@univ.edu',
          password: 'Password123!',
          role: 'student',
          captchaToken: 'token_when_service_down',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('CAPTCHA_FAILED');
      expect(res.body.error.message).toContain('verification service unavailable');
    });

    it('fails closed (returns 400 CAPTCHA_FAILED) when provider returns 500 error in production', async () => {
      process.env.CAPTCHA_PROVIDER = 'turnstile';
      process.env.NODE_ENV = 'production';

      global.fetch = async () => {
        return {
          ok: false,
          status: 500,
          statusText: 'Internal Server Error',
        };
      };

      const res = await request(app)
        .post('/api/auth/forgot-password')
        .send({
          email: 'test.outage@univ.edu',
          captchaToken: 'token_during_500_outage',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('CAPTCHA_FAILED');
    });
  });
});
