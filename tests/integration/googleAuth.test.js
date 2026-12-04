import { jest } from '@jest/globals';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { OAuth2Client } from 'google-auth-library';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { CoinLedger } from '../../src/models/CoinLedger.js';
import { ECONOMY } from '../../src/config/economy.js';
import config from '../../src/config/env.js';
import { registerListeners } from '../../src/services/listeners/index.js';
import { eventBus, EVENTS } from '../../src/utils/events.js';

describe('Integration: Google Sign-In (POST /api/auth/google)', () => {
  let mongoReplSet;
  let app;
  let verifySpy;
  let ipCounter = 1;
  const nextIp = () => `10.0.1.${ipCounter++}`;
  const originalGoogleClientId = process.env.GOOGLE_CLIENT_ID;
  const TEST_CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';

  const mockGooglePayload = (overrides = {}) => {
    const payload = {
      sub: 'google-sub-12345',
      email: 'Google.Student@college.edu',
      email_verified: true,
      name: 'Google Student',
      aud: TEST_CLIENT_ID,
      ...overrides,
    };
    verifySpy.mockResolvedValueOnce({
      getPayload: () => payload,
    });
    return payload;
  };

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(mongoReplSet.getUri());
    await User.init();
    await CoinLedger.init();
    registerListeners();
  });

  afterAll(async () => {
    if (originalGoogleClientId === undefined) {
      delete process.env.GOOGLE_CLIENT_ID;
    } else {
      process.env.GOOGLE_CLIENT_ID = originalGoogleClientId;
    }
    await mongoose.disconnect();
    await mongoReplSet.stop();
  });

  beforeEach(async () => {
    await User.deleteMany({});
    await CoinLedger.deleteMany({});
    process.env.GOOGLE_CLIENT_ID = TEST_CLIENT_ID;
    app = createApp();
    app.set('trust proxy', 1);
    verifySpy = jest.spyOn(OAuth2Client.prototype, 'verifyIdToken');
  });

  const postGoogle = (body, ip = nextIp()) =>
    request(app).post('/api/auth/google').set('X-Forwarded-For', ip).send(body);

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('returns 501 GOOGLE_AUTH_DISABLED when GOOGLE_CLIENT_ID is not set', async () => {
    delete process.env.GOOGLE_CLIENT_ID;

    const res = await postGoogle({ credential: 'any-token' });

    expect(res.status).toBe(501);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('GOOGLE_AUTH_DISABLED');
    expect(verifySpy).not.toHaveBeenCalled();
  });

  test('rejects invalid or expired Google token with 401 INVALID_GOOGLE_TOKEN', async () => {
    verifySpy.mockRejectedValueOnce(new Error('Token used too late'));

    const res = await postGoogle({ credential: 'expired-token' });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_GOOGLE_TOKEN');
  });

  test('rejects wrong audience with 401 INVALID_GOOGLE_TOKEN and passes configured audience', async () => {
    verifySpy.mockRejectedValueOnce(new Error('Wrong recipient, payload audience != requiredAudience'));

    const res = await postGoogle({ credential: 'wrong-aud-token' });

    expect(verifySpy).toHaveBeenCalledWith({
      idToken: 'wrong-aud-token',
      audience: TEST_CLIENT_ID,
    });
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_GOOGLE_TOKEN');
  });

  test('rejects unverified email (email_verified !== true) with 401 INVALID_GOOGLE_TOKEN', async () => {
    mockGooglePayload({ email_verified: false });

    const res = await postGoogle({ credential: 'unverified-email-token' });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_GOOGLE_TOKEN');
  });

  test('new user without role/college returns 409 NEEDS_PROFILE with email and name', async () => {
    mockGooglePayload({
      sub: 'google-sub-new-1',
      email: 'New.User@college.edu',
      name: 'New Google User',
    });

    const res = await postGoogle({ credential: 'valid-token-no-profile' });

    expect(res.status).toBe(409);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('NEEDS_PROFILE');
    expect(res.body.error.details).toEqual({
      email: 'new.user@college.edu',
      name: 'New Google User',
    });

    const userCount = await User.countDocuments({ email: 'new.user@college.edu' });
    expect(userCount).toBe(0);
  });

  test('new student with role and college creates user, sets cookie, emits event, and grants 100 SkillCoin signup bonus once', async () => {
    let emitted = null;
    const listener = (payload) => {
      emitted = payload;
    };
    eventBus.on(EVENTS.USER_REGISTERED, listener);

    mockGooglePayload({
      sub: 'google-sub-student-1',
      email: 'New.Student@college.edu',
      name: 'New Google Student',
    });

    const res = await postGoogle({
      credential: 'valid-token-new-student',
      role: 'student',
      college: 'NIT Campus',
    });

    eventBus.off(EVENTS.USER_REGISTERED, listener);

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user).toMatchObject({
      name: 'New Google Student',
      email: 'new.student@college.edu',
      role: 'student',
      college: 'NIT Campus',
      isPremium: false,
    });
    expect(res.body.data.user.passwordHash).toBeUndefined();
    expect(res.body.data.user.googleId).toBeUndefined();

    const cookies = res.headers['set-cookie'];
    expect(cookies).toBeDefined();
    expect(cookies[0]).toMatch(/token=/);
    expect(cookies[0]).toMatch(/HttpOnly/i);

    expect(emitted).toEqual({
      userId: res.body.data.user.id,
      role: 'student',
    });

    // Wait briefly for async ledger listener transaction to commit
    await new Promise((resolve) => setTimeout(resolve, 150));

    const updatedUser = await User.findById(res.body.data.user.id);
    expect(updatedUser.coinBalance).toBe(ECONOMY.SIGNUP_BONUS);

    const ledgerEntries = await CoinLedger.find({
      userId: updatedUser._id,
      reason: 'signup_bonus',
    });
    expect(ledgerEntries).toHaveLength(1);
    expect(ledgerEntries[0].delta).toBe(ECONOMY.SIGNUP_BONUS);

    // Subsequent login does NOT grant bonus again
    mockGooglePayload({
      sub: 'google-sub-student-1',
      email: 'New.Student@college.edu',
      name: 'New Google Student',
    });

    const loginRes = await postGoogle({ credential: 'valid-token-existing-student' });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.user.coinBalance).toBe(ECONOMY.SIGNUP_BONUS);

    const ledgerAfter = await CoinLedger.find({
      userId: updatedUser._id,
      reason: 'signup_bonus',
    });
    expect(ledgerAfter).toHaveLength(1);
  });

  test('existing password user with matching verified email links googleId and logs in', async () => {
    const regRes = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Existing Password User',
        email: 'existing.pw@college.edu',
        password: 'Password123!',
        role: 'requester',
        college: 'State Univ',
      });
    expect(regRes.status).toBe(201);

    mockGooglePayload({
      sub: 'google-sub-linked-1',
      email: 'EXISTING.PW@college.edu',
      name: 'Existing Password User',
    });

    const res = await postGoogle({ credential: 'valid-token-link' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.id).toBe(regRes.body.data.user.id);
    expect(res.body.data.user.role).toBe('requester');
    expect(res.headers['set-cookie'][0]).toMatch(/HttpOnly/i);

    const dbUser = await User.findById(regRes.body.data.user.id);
    expect(dbUser.googleId).toBe('google-sub-linked-1');
  });

  test('existing google user logs in by googleId with 200 and httpOnly cookie', async () => {
    await User.create({
      name: 'Existing Google User',
      email: 'google.only@college.edu',
      googleId: 'google-sub-existing-only',
      role: 'student',
      college: 'Tech Institute',
    });

    mockGooglePayload({
      sub: 'google-sub-existing-only',
      email: 'google.only@college.edu',
      name: 'Existing Google User',
    });

    const res = await postGoogle({ credential: 'valid-token-existing' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe('google.only@college.edu');
    expect(res.headers['set-cookie'][0]).toMatch(/token=/);
    expect(res.headers['set-cookie'][0]).toMatch(/HttpOnly/i);
  });

  test('rejects role=moderator with 422 VALIDATION_ERROR', async () => {
    mockGooglePayload({
      sub: 'google-sub-mod-attempt',
      email: 'wannabe.mod@college.edu',
      name: 'Wannabe Mod',
    });

    const res = await postGoogle({
      credential: 'valid-token-mod-role',
      role: 'moderator',
      college: 'Admin College',
    });

    expect(res.status).toBe(422);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('refuses existing moderator account with 403 FORBIDDEN_ROLE and does not link googleId', async () => {
    const mod = await User.create({
      name: 'Platform Moderator',
      email: 'mod@skillbridge.edu',
      passwordHash: '$2b$12$e80yq9g2hP5k5MhH7/W6/ek0K3Zg6y7qG47gqXG.75P3KkO3qCg5K',
      role: 'moderator',
    });

    mockGooglePayload({
      sub: 'google-sub-mod-real',
      email: 'mod@skillbridge.edu',
      name: 'Platform Moderator',
    });

    const res = await postGoogle({ credential: 'valid-token-existing-mod' });

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('FORBIDDEN_ROLE');

    const dbMod = await User.findById(mod._id);
    expect(dbMod.googleId).toBeUndefined();
  });

  test('suspended user is refused with 403 ACCOUNT_SUSPENDED (same as password login)', async () => {
    await User.create({
      name: 'Suspended Google User',
      email: 'suspended.google@college.edu',
      googleId: 'google-sub-suspended',
      role: 'student',
      college: 'Tech Campus',
      suspended: true,
    });

    mockGooglePayload({
      sub: 'google-sub-suspended',
      email: 'suspended.google@college.edu',
      name: 'Suspended Google User',
    });

    const res = await postGoogle({ credential: 'valid-token-suspended' });

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');
  });

  test('password login on google-only account (no passwordHash) fails with 401 INVALID_CREDENTIALS and does not crash', async () => {
    await User.create({
      name: 'Google Only Account',
      email: 'nopw.google@college.edu',
      googleId: 'google-sub-nopw',
      role: 'student',
      college: 'Tech Campus',
    });

    const res = await request(app)
      .post('/api/auth/login')
      .send({
        email: 'nopw.google@college.edu',
        password: 'SomePassword123!',
      });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  test('auth rate limiter applies to POST /api/auth/google (returns 429 RATE_LIMITED)', async () => {
    const maxAttempts = config.RATE_LIMIT_AUTH_MAX;
    const rateLimitIp = '10.99.99.99';

    for (let i = 0; i < maxAttempts; i++) {
      verifySpy.mockRejectedValueOnce(new Error('Invalid token'));
      const res = await postGoogle({ credential: `bad-token-${i}` }, rateLimitIp);
      expect(res.status).toBe(401);
    }

    const limitedRes = await postGoogle({ credential: 'one-too-many' }, rateLimitIp);

    expect(limitedRes.status).toBe(429);
    expect(limitedRes.body.success).toBe(false);
    expect(limitedRes.body.error.code).toBe('RATE_LIMITED');
  });
});
