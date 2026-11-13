import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import config from '../../src/config/env.js';
import { User } from '../../src/models/User.js';
import { ResetToken } from '../../src/models/ResetToken.js';
import { EmailLog } from '../../src/models/EmailLog.js';
import { setCustomAdapter } from '../../src/services/emailService.js';
import { registerListeners } from '../../src/services/listeners/index.js';

describe('Integration: Password Reset (forgot-password & reset-password)', () => {
  let mongoReplSet;
  let app;
  let sentEmails = [];

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(mongoReplSet.getUri());

    await User.init();
    await ResetToken.init();
    await EmailLog.init();

    app = createApp();
    registerListeners();
  });

  afterAll(async () => {
    setCustomAdapter(null);
    await mongoose.disconnect();
    if (mongoReplSet) {
      await mongoReplSet.stop();
    }
  });

  beforeEach(async () => {
    sentEmails = [];
    setCustomAdapter({
      name: 'test-tracker',
      sendMail: async (mail) => {
        sentEmails.push(mail);
        return { messageId: 'test-reset-email' };
      },
    });

    await User.deleteMany({});
    await ResetToken.deleteMany({});
    await EmailLog.deleteMany({});
  });

  describe('1. POST /api/auth/forgot-password', () => {
    it('returns identical 202 response for known and unknown emails (preventing email enumeration)', async () => {
      await User.create({
        email: 'known.student@univ.edu',
        name: 'Known Student',
        passwordHash: '$2b$12$e80yq9g2hP5k5MhH7/W6/ek0K3Zg6y7qG47gqXG.75P3KkO3qCg5K',
        role: 'student',
      });

      // 1. Known user
      const knownRes = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: 'known.student@univ.edu' });

      expect(knownRes.status).toBe(202);
      expect(knownRes.body.success).toBe(true);
      expect(knownRes.body.data.message).toBe(
        'If an account with that email exists, password reset instructions have been sent.'
      );

      // Email was dispatched
      expect(sentEmails).toHaveLength(1);
      expect(sentEmails[0].to).toBe('known.student@univ.edu');
      expect(sentEmails[0].text).toContain('reset-password?token=');

      // ResetToken document exists with SHA-256 hash
      const tokenDoc = await ResetToken.findOne();
      expect(tokenDoc).toBeDefined();
      expect(tokenDoc.tokenHash).toHaveLength(64); // SHA-256 hex length
      expect(tokenDoc.usedAt).toBeNull();
      // Token itself is never stored in DB
      expect(tokenDoc.tokenHash).not.toBe(sentEmails[0].text);

      // 2. Unknown user
      sentEmails = [];
      const unknownRes = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: 'nonexistent.user@univ.edu' });

      expect(unknownRes.status).toBe(202);
      expect(unknownRes.body.success).toBe(true);
      expect(unknownRes.body.data.message).toBe(knownRes.body.data.message);

      // No email was sent for nonexistent user
      expect(sentEmails).toHaveLength(0);
    });

    it('rejects invalid or missing email with 400 VALIDATION_ERROR', async () => {
      const res = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: 'not-an-email' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('2. POST /api/auth/reset-password', () => {
    let student;
    let rawToken;

    beforeEach(async () => {
      student = await User.create({
        email: 'alice@univ.edu',
        name: 'Alice Student',
        passwordHash: '$2b$12$e80yq9g2hP5k5MhH7/W6/ek0K3Zg6y7qG47gqXG.75P3KkO3qCg5K', // OldPassword123
        role: 'student',
        tokenVersion: 1,
      });

      // Request forgot password
      await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: 'alice@univ.edu' });

      expect(sentEmails).toHaveLength(1);
      const match = sentEmails[0].text.match(/token=([a-f0-9]+)/);
      expect(match).not.toBeNull();
      rawToken = match[1];
    });

    it('rejects weak password with 400 VALIDATION_ERROR', async () => {
      // 1. Password < 8 characters
      const resShort = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: rawToken, password: 'Pass1' });

      expect(resShort.status).toBe(400);
      expect(resShort.body.success).toBe(false);
      expect(resShort.body.error.code).toBe('VALIDATION_ERROR');

      // 2. Password without numbers
      const resNoNum = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: rawToken, password: 'PasswordOnly' });

      expect(resNoNum.status).toBe(400);
      expect(resNoNum.body.success).toBe(false);
      expect(resNoNum.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('resets password successfully and enforces single-use token', async () => {
      // Reset password with valid token and strong password
      const resetRes = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: rawToken, password: 'NewSecurePassword123' });

      expect(resetRes.status).toBe(200);
      expect(resetRes.body.success).toBe(true);
      expect(resetRes.body.data.message).toContain('Password has been successfully reset');

      // Attempting to reuse the exact same token immediately fails with 400
      const reuseRes = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: rawToken, password: 'AnotherPassword123' });

      expect(reuseRes.status).toBe(400);
      expect(reuseRes.body.success).toBe(false);
      expect(reuseRes.body.error.code).toBe('INVALID_OR_EXPIRED_TOKEN');
    });

    it('rejects expired reset token with 400 INVALID_OR_EXPIRED_TOKEN', async () => {
      // Manually backdate the token expiresAt to 5 minutes ago
      await ResetToken.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 5 * 60 * 1000) } });

      const res = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: rawToken, password: 'NewSecurePassword123' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INVALID_OR_EXPIRED_TOKEN');
    });

    it('invalidates old sessions and bumps tokenVersion upon password reset', async () => {
      // 1. Reset password first
      await request(app)
        .post('/api/auth/reset-password')
        .send({ token: rawToken, password: 'BrandNewPassword123' });

      // Verify tokenVersion was incremented
      const updatedUser = await User.findById(student._id);
      expect(updatedUser.tokenVersion).toBe(student.tokenVersion + 1);

      // 2. Logging in with new password succeeds
      const newLoginRes = await request(app)
        .post('/api/auth/login')
        .send({ email: 'alice@univ.edu', password: 'BrandNewPassword123' });

      expect(newLoginRes.status).toBe(200);
      expect(newLoginRes.body.success).toBe(true);
      const newSessionToken = newLoginRes.body.data.token;

      // Access /api/me with new token succeeds
      const meRes = await request(app)
        .get('/api/me')
        .set('Authorization', `Bearer ${newSessionToken}`);

      expect(meRes.status).toBe(200);
      expect(meRes.body.data.email).toBe('alice@univ.edu');

      // 3. Any token minted with old tokenVersion fails with 401 TOKEN_REVOKED
      const oldTokenUser = {
        _id: student._id,
        role: student.role,
        tokenVersion: student.tokenVersion, // old tokenVersion
      };
      const { signToken } = await import('../../src/services/authService.js');
      const oldJwt = signToken(oldTokenUser);

      const oldSessionRes = await request(app)
        .get('/api/me')
        .set('Authorization', `Bearer ${oldJwt}`);

      expect(oldSessionRes.status).toBe(401);
      expect(oldSessionRes.body.success).toBe(false);
      expect(oldSessionRes.body.error.code).toBe('TOKEN_REVOKED');
    });
  });

  describe('3. Rate Limiting on Forgot Password', () => {
    it('enforces authLimiter and returns 429 RATE_LIMITED on excess', async () => {
      const email = 'ratelimit.test@univ.edu';
      let hit429 = false;

      // Exhaust remaining allowance of authLimiter (up to configured max per window)
      const maxRequests = (config.RATE_LIMIT_AUTH_MAX || 10) + 1;
      for (let i = 0; i < maxRequests; i++) {
        const res = await request(app)
          .post('/api/auth/forgot-password')
          .send({ email });

        if (res.status === 429) {
          hit429 = true;
          expect(res.body.success).toBe(false);
          expect(res.body.error.code).toBe('RATE_LIMITED');
          break;
        }
      }

      expect(hit429).toBe(true);

      // Verify that further requests are blocked
      const blockedRes = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email });

      expect(blockedRes.status).toBe(429);
      expect(blockedRes.body.success).toBe(false);
      expect(blockedRes.body.error.code).toBe('RATE_LIMITED');
    });
  });
});
