import request from 'supertest';
import mongoose from 'mongoose';
import express from 'express';
import { MongoMemoryServer } from 'mongodb-memory-server';
import cookieParser from 'cookie-parser';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { seedModerator } from '../../scripts/seedModerator.js';
import { requireRole, authenticate } from '../../src/middleware/auth.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { eventBus, EVENTS } from '../../src/utils/events.js';
import config from '../../src/config/env.js';

describe('Integration: Authentication and Role-Based Access Control', () => {
  let mongoServer;
  let app;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await mongoose.connect(uri);
    app = createApp();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  afterEach(async () => {
    await User.deleteMany({});
  });

  describe('POST /api/auth/register', () => {
    test('register happy path creates user, sets httpOnly cookie, and emits user.registered', async () => {
      let registeredEvent = null;
      const listener = (payload) => {
        registeredEvent = payload;
      };
      eventBus.on(EVENTS.USER_REGISTERED, listener);

      const res = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Jane Student',
          email: 'Jane.Student@college.edu',
          password: 'Password123!',
          role: 'student',
          college: 'Engineering College',
        });

      eventBus.off(EVENTS.USER_REGISTERED, listener);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user).toMatchObject({
        name: 'Jane Student',
        email: 'jane.student@college.edu',
        role: 'student',
        college: 'Engineering College',
        isPremium: false,
      });
      expect(res.body.data.user.passwordHash).toBeUndefined();
      expect(res.body.data.token).toBeDefined();

      // Check cookie
      const cookies = res.headers['set-cookie'];
      expect(cookies).toBeDefined();
      expect(cookies[0]).toMatch(/token=/);
      expect(cookies[0]).toMatch(/HttpOnly/i);

      // Check event emitted
      expect(registeredEvent).not.toBeNull();
      expect(registeredEvent.userId).toBe(res.body.data.user.id);
      expect(registeredEvent.role).toBe('student');
    });

    test('duplicate email returns 409 DUPLICATE in standard envelope', async () => {
      await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Jane Student',
          email: 'duplicate@college.edu',
          password: 'Password123!',
          role: 'student',
        });

      const res = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Another Student',
          email: 'DUPLICATE@college.edu',
          password: 'Password123!',
          role: 'student',
        });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('DUPLICATE');
    });

    test('weak password returns 400 VALIDATION_ERROR', async () => {
      // Missing number
      const res1 = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Jane Student',
          email: 'weak1@college.edu',
          password: 'onlyletters',
          role: 'student',
        });
      expect(res1.status).toBe(400);
      expect(res1.body.error.code).toBe('VALIDATION_ERROR');

      // Shorter than 8 chars
      const res2 = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Jane Student',
          email: 'weak2@college.edu',
          password: 'pass1',
          role: 'student',
        });
      expect(res2.status).toBe(400);
      expect(res2.body.error.code).toBe('VALIDATION_ERROR');
    });

    test('moderator role is rejected on public register', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Fake Moderator',
          email: 'fake.mod@college.edu',
          password: 'Password123!',
          role: 'moderator',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('POST /api/auth/login', () => {
    beforeEach(async () => {
      await request(app)
        .post('/api/auth/register')
        .send({
          name: 'John Doe',
          email: 'john.doe@campus.edu',
          password: 'CorrectPassword123!',
          role: 'requester',
        });
    });

    test('login happy path authenticates, sets cookie, and returns user data', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'JOHN.DOE@campus.edu',
          password: 'CorrectPassword123!',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.email).toBe('john.doe@campus.edu');
      expect(res.body.data.user.role).toBe('requester');
      expect(res.body.data.user.passwordHash).toBeUndefined();
      expect(res.body.data.token).toBeDefined();

      const cookies = res.headers['set-cookie'];
      expect(cookies[0]).toMatch(/token=/);
      expect(cookies[0]).toMatch(/HttpOnly/i);
    });

    test('wrong password and unknown email return identical 401 INVALID_CREDENTIALS responses', async () => {
      // Wrong password
      const wrongPassRes = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'john.doe@campus.edu',
          password: 'WrongPassword999!',
        });

      // Unknown email
      const unknownEmailRes = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'nobody.exists@campus.edu',
          password: 'SomeRandomPassword123!',
        });

      expect(wrongPassRes.status).toBe(401);
      expect(unknownEmailRes.status).toBe(401);

      expect(wrongPassRes.body).toEqual({
        success: false,
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid email or password',
        },
      });

      expect(unknownEmailRes.body).toEqual(wrongPassRes.body);
    });

    test('suspended user is blocked with 403 ACCOUNT_SUSPENDED', async () => {
      await User.updateOne({ email: 'john.doe@campus.edu' }, { suspended: true });

      const res = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'john.doe@campus.edu',
          password: 'CorrectPassword123!',
        });

      expect(res.status).toBe(403);
      expect(res.body).toEqual({
        success: false,
        error: {
          code: 'ACCOUNT_SUSPENDED',
          message: 'Your account has been suspended',
        },
      });
    });
  });

  describe('GET /api/me & Session Authentication', () => {
    let studentCookie;
    let studentToken;

    beforeEach(async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Student User',
          email: 'student.user@campus.edu',
          password: 'Password123!',
          role: 'student',
          college: 'University Campus',
        });
      studentToken = res.body.data.token;
      studentCookie = res.headers['set-cookie'][0];
    });

    test('works with cookie-based session', async () => {
      const res = await request(app)
        .get('/api/me')
        .set('Cookie', [studentCookie]);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toMatchObject({
        name: 'Student User',
        email: 'student.user@campus.edu',
        role: 'student',
        college: 'University Campus',
        isPremium: false,
      });
    });

    test('works with Authorization Bearer header', async () => {
      const res = await request(app)
        .get('/api/me')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.email).toBe('student.user@campus.edu');
    });

    test('fails with 401 UNAUTHORIZED when no credentials provided', async () => {
      const res = await request(app).get('/api/me');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    test('tokenVersion mismatch is rejected with 401 TOKEN_REVOKED', async () => {
      // Increment tokenVersion in database (invalidating previous tokens)
      await User.updateOne({ email: 'student.user@campus.edu' }, { $inc: { tokenVersion: 1 } });

      const res = await request(app)
        .get('/api/me')
        .set('Cookie', [studentCookie]);

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('TOKEN_REVOKED');
    });

    test('suspended user is blocked on authenticated requests', async () => {
      await User.updateOne({ email: 'student.user@campus.edu' }, { suspended: true });

      const res = await request(app)
        .get('/api/me')
        .set('Cookie', [studentCookie]);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');
    });

    test('POST /api/auth/logout clears token cookie', async () => {
      const res = await request(app)
        .post('/api/auth/logout')
        .set('Cookie', [studentCookie]);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      const cookies = res.headers['set-cookie'];
      expect(cookies[0]).toMatch(/token=;/);
    });
  });

  describe('Role-Based Authorization (requireRole middleware)', () => {
    let customApp;

    beforeAll(() => {
      customApp = express();
      customApp.use(express.json());
      // Cookie parser is required for reading auth cookie in authenticate middleware
      customApp.use(cookieParser());

      // Define role-protected test routes
      customApp.get(
        '/api/test/moderator-only',
        authenticate,
        requireRole('moderator'),
        (req, res) => res.json({ success: true, message: 'Welcome moderator' })
      );
      customApp.get(
        '/api/test/requester-only',
        authenticate,
        requireRole('requester'),
        (req, res) => res.json({ success: true, message: 'Welcome requester' })
      );

      customApp.use(errorHandler);
    });

    test('requireRole blocks the wrong role with 403 FORBIDDEN', async () => {
      const registerRes = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'A Student',
          email: 'student.role.test@campus.edu',
          password: 'Password123!',
          role: 'student',
        });
      const cookie = registerRes.headers['set-cookie'][0];

      // Student tries to access moderator route
      const res = await request(customApp)
        .get('/api/test/moderator-only')
        .set('Cookie', [cookie]);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    test('requireRole permits user with allowed role', async () => {
      const registerRes = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'A Requester',
          email: 'requester.role.test@campus.edu',
          password: 'Password123!',
          role: 'requester',
        });
      const cookie = registerRes.headers['set-cookie'][0];

      const res = await request(customApp)
        .get('/api/test/requester-only')
        .set('Cookie', [cookie]);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('Welcome requester');
    });
  });

  describe('Moderator Seed Script (scripts/seedModerator.js)', () => {
    test('seedModerator creates moderator account idempotently', async () => {
      const mod1 = await seedModerator();
      expect(mod1.email).toBe(config.MODERATOR_EMAIL.toLowerCase().trim());
      expect(mod1.role).toBe('moderator');

      // Second run must be idempotent and return existing user
      const mod2 = await seedModerator();
      expect(mod2._id.toString()).toBe(mod1._id.toString());

      // User can login with moderator credentials
      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({
          email: config.MODERATOR_EMAIL,
          password: config.MODERATOR_PASSWORD,
        });

      expect(loginRes.status).toBe(200);
      expect(loginRes.body.data.user.role).toBe('moderator');
    });
  });
});
