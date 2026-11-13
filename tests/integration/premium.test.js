import request from 'supertest';
import express from 'express';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { CoinLedger } from '../../src/models/CoinLedger.js';
import { signToken } from '../../src/services/authService.js';
import { requirePremium } from '../../src/middleware/requirePremium.js';
import { authenticate } from '../../src/middleware/auth.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { PREMIUM_FEATURE_KEYS } from '../../src/config/premiumFeatures.js';

describe('Integration: Premium Pass Engine & Endpoints', () => {
  let mongoReplSet;
  let app;
  let protectedApp;
  let testStudent;
  let studentToken;
  let testModerator;
  let moderatorToken;

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(mongoReplSet.getUri());
    await User.init();
    await CoinLedger.init();

    app = createApp();

    // Isolated test app to verify requirePremium middleware behavior
    protectedApp = express();
    protectedApp.use(express.json());
    protectedApp.get(
      '/api/test-premium-protected',
      authenticate,
      requirePremium(PREMIUM_FEATURE_KEYS.EXPLAINABLE_MATCH),
      (req, res) => {
        res.json({ success: true, data: { access: 'granted' } });
      }
    );
    protectedApp.use(errorHandler);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoReplSet.stop();
  });

  beforeEach(async () => {
    await User.deleteMany({});
    await CoinLedger.deleteMany({});

    testStudent = await User.create({
      name: 'Regular Student',
      email: 'student@campus.edu',
      passwordHash: 'dummyhash1234567890',
      role: 'student',
      coinBalance: 100,
    });
    studentToken = signToken(testStudent);

    testModerator = await User.create({
      name: 'Campus Moderator',
      email: 'mod@campus.edu',
      passwordHash: 'dummyhash1234567890',
      role: 'moderator',
      coinBalance: 0,
    });
    moderatorToken = signToken(testModerator);
  });

  describe('1. GET /api/premium/pricing', () => {
    it('returns plans and feature registry with keys and descriptions', async () => {
      const res = await request(app).get('/api/premium/pricing');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.plans).toHaveLength(2);
      expect(res.body.data.plans[0]).toMatchObject({ plan: '7d', coins: 60 });
      expect(res.body.data.plans[1]).toMatchObject({ plan: '30d', coins: 150 });

      expect(res.body.data.features).toBeInstanceOf(Array);
      expect(res.body.data.features.length).toBeGreaterThanOrEqual(10);
      const featureKeys = res.body.data.features.map((f) => f.key);
      expect(featureKeys).toContain('explainable_match');
      expect(featureKeys).toContain('profile_views');
      expect(featureKeys).toContain('proposal_helper');
      expect(featureKeys).toContain('early_access');
    });
  });

  describe('2. GET /api/premium/status', () => {
    it('returns 401 when unauthenticated', async () => {
      const res = await request(app).get('/api/premium/status');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('returns non-premium status and initial balance for normal student', async () => {
      const res = await request(app)
        .get('/api/premium/status')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toEqual({
        isPremium: false,
        premiumUntil: null,
        balance: 100,
      });
    });
  });

  describe('3. POST /api/premium/purchase', () => {
    it('returns 400 when Idempotency-Key header is missing', async () => {
      const res = await request(app)
        .post('/api/premium/purchase')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ plan: '7d' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    });

    it('returns 400 for invalid plan name', async () => {
      const res = await request(app)
        .post('/api/premium/purchase')
        .set('Authorization', `Bearer ${studentToken}`)
        .set('Idempotency-Key', 'idem-test-invalid')
        .send({ plan: 'invalid-plan' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('returns 409 INSUFFICIENT_COINS when student balance is too low', async () => {
      // 30d pass costs 150, student has 100
      const res = await request(app)
        .post('/api/premium/purchase')
        .set('Authorization', `Bearer ${studentToken}`)
        .set('Idempotency-Key', 'idem-short-30d')
        .send({ plan: '30d' });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('INSUFFICIENT_COINS');
    });

    it('successfully purchases 7d pass with Idempotency-Key and updates status', async () => {
      const res = await request(app)
        .post('/api/premium/purchase')
        .set('Authorization', `Bearer ${studentToken}`)
        .set('Idempotency-Key', 'idem-pass-001')
        .send({ plan: '7d' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.isPremium).toBe(true);
      expect(res.body.data.balance).toBe(40);
      expect(res.body.data.premiumUntil).toBeTruthy();

      // Check GET /api/premium/status reflects updated pass
      const statusRes = await request(app)
        .get('/api/premium/status')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(statusRes.status).toBe(200);
      expect(statusRes.body.data.isPremium).toBe(true);
      expect(statusRes.body.data.balance).toBe(40);
      expect(statusRes.body.data.premiumUntil).toBe(res.body.data.premiumUntil);
    });

    it('replaying the purchase with same Idempotency-Key does not charge again', async () => {
      const key = 'idem-pass-replay';

      const firstRes = await request(app)
        .post('/api/premium/purchase')
        .set('Authorization', `Bearer ${studentToken}`)
        .set('Idempotency-Key', key)
        .send({ plan: '7d' });

      expect(firstRes.status).toBe(200);
      expect(firstRes.body.data.balance).toBe(40);

      const secondRes = await request(app)
        .post('/api/premium/purchase')
        .set('Authorization', `Bearer ${studentToken}`)
        .set('Idempotency-Key', key)
        .send({ plan: '7d' });

      expect(secondRes.status).toBe(200);
      expect(secondRes.body.data.balance).toBe(40);
      expect(secondRes.body.data.premiumUntil).toBe(firstRes.body.data.premiumUntil);

      const count = await CoinLedger.countDocuments({
        userId: testStudent._id,
        refId: key,
      });
      expect(count).toBe(1);
    });
  });

  describe('4. requirePremium Middleware', () => {
    it('returns 403 PREMIUM_REQUIRED with details {feature, plans} when student has no pass', async () => {
      const res = await request(protectedApp)
        .get('/api/test-premium-protected')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('PREMIUM_REQUIRED');
      expect(res.body.error.details).toBeDefined();
      expect(res.body.error.details.feature).toBe(PREMIUM_FEATURE_KEYS.EXPLAINABLE_MATCH);
      expect(res.body.error.details.plans).toHaveLength(2);
    });

    it('returns 403 PREMIUM_REQUIRED when student pass has expired', async () => {
      await User.findByIdAndUpdate(testStudent._id, {
        premiumUntil: new Date(Date.now() - 60000), // 1 min ago
      });

      const res = await request(protectedApp)
        .get('/api/test-premium-protected')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('PREMIUM_REQUIRED');
    });

    it('allows access when student has an active pass', async () => {
      await User.findByIdAndUpdate(testStudent._id, {
        premiumUntil: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      });

      const res = await request(protectedApp)
        .get('/api/test-premium-protected')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.access).toBe('granted');
    });

    it('moderators bypass requirePremium without needing a pass', async () => {
      const res = await request(protectedApp)
        .get('/api/test-premium-protected')
        .set('Authorization', `Bearer ${moderatorToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.access).toBe('granted');
    });
  });
});
