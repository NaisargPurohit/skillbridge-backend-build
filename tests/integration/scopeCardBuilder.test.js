import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Project } from '../../src/models/Project.js';
import { signToken } from '../../src/services/authService.js';

describe('Integration: AI Scope Card Builder (POST /api/ai/scope-card)', () => {
  let mongoServer;
  let app;

  let verifiedRequester;
  let verifiedRequesterToken;

  let unverifiedRequester;
  let unverifiedRequesterToken;

  let studentUser;
  let studentToken;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await mongoose.connect(uri);

    await User.init();
    await Organisation.init();
    await Project.init();

    app = createApp();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await User.deleteMany({});
    await Organisation.deleteMany({});
    await Project.deleteMany({});

    // 1. Verified Requester
    verifiedRequester = await User.create({
      name: 'Verified Requester',
      email: 'verified.req@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'requester',
    });
    verifiedRequesterToken = signToken(verifiedRequester);

    await Organisation.create({
      ownerId: verifiedRequester._id,
      name: 'Robotics Club',
      type: 'club',
      contactEmail: 'robotics@campus.edu',
      status: 'verified',
    });

    // 2. Unverified Requester
    unverifiedRequester = await User.create({
      name: 'Unverified Requester',
      email: 'unverified.req@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'requester',
    });
    unverifiedRequesterToken = signToken(unverifiedRequester);

    await Organisation.create({
      ownerId: unverifiedRequester._id,
      name: 'New Pending Club',
      type: 'club',
      contactEmail: 'pending@campus.edu',
      status: 'pending',
    });

    // 3. Student User
    studentUser = await User.create({
      name: 'Student User',
      email: 'student@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
    });
    studentToken = signToken(studentUser);
  });

  describe('Role & Verification Checks', () => {
    test('student role is rejected with 403 FORBIDDEN', async () => {
      const res = await request(app)
        .post('/api/ai/scope-card')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ text: 'Need a mobile app redesign in 15 hours.' });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    test('requester without verified organisation is rejected with 403 ORG_NOT_VERIFIED', async () => {
      const res = await request(app)
        .post('/api/ai/scope-card')
        .set('Authorization', `Bearer ${unverifiedRequesterToken}`)
        .send({ text: 'Need a mobile app redesign in 15 hours.' });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('ORG_NOT_VERIFIED');
    });

    test('requester with verified organisation succeeds without needing a premium pass', async () => {
      const res = await request(app)
        .post('/api/ai/scope-card')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({ text: 'Need a mobile app redesign in 15 hours.' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });
  });

  describe('Text Length & Input Validation', () => {
    test('rejects text exceeding 2000 characters with 400 VALIDATION_ERROR', async () => {
      const longText = 'A'.repeat(2001);
      const res = await request(app)
        .post('/api/ai/scope-card')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({ text: longText });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('AI Scope Card Extraction & Fallback Behavior', () => {
    test('valid JSON path returns structured card, needsInput, and source ai', async () => {
      const promptText =
        'We need a complete redesign of our student activities mobile app. Deliverable is an interactive Figma prototype. We estimate 20 hours of work.';

      const res = await request(app)
        .post('/api/ai/scope-card')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({ text: promptText });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const data = res.body.data;
      expect(data.source).toBe('ai');
      expect(data).toHaveProperty('card');
      expect(data.card.title).toBe('Campus Mobile App Redesign');
      expect(data.card.deliverable).toBe('Interactive Figma design and component library');
      expect(data.card.effortHours).toBe(20);
      expect(Array.isArray(data.card.skills)).toBe(true);

      // Verify needsInput lists fields not stated in the prompt (e.g. dueDate, compensation, amountInr)
      expect(Array.isArray(data.needsInput)).toBe(true);
      expect(data.needsInput).toContain('dueDate');
      expect(data.needsInput).toContain('compensation');
      expect(data.needsInput).toContain('amountInr');
      expect(data.needsInput).toContain('revisionLimit');

      expect(Array.isArray(data.droppedSkills)).toBe(true);
      expect(data.droppedSkills).toHaveLength(0);

      // Nothing was saved to the database
      const projects = await Project.find({});
      expect(projects).toHaveLength(0);
    });

    test('malformed JSON from the mock is rejected and falls back to heuristic extractor', async () => {
      const promptText =
        'Please build our system: malformed_json_test. We need 15 hours of work due 2026-12-01. Deliverable: Drone prototype.';

      const res = await request(app)
        .post('/api/ai/scope-card')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({ text: promptText });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const data = res.body.data;
      expect(data.source).toBe('heuristic');
      expect(data.card.effortHours).toBe(15);
      expect(data.card.dueDate).toContain('2026-12-01');
      expect(Array.isArray(data.needsInput)).toBe(true);
    });

    test('unknown skills returned from model are dropped and listed in droppedSkills', async () => {
      const promptText = 'Need help with unknown_skill_test on our project.';

      const res = await request(app)
        .post('/api/ai/scope-card')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`)
        .send({ text: promptText });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const data = res.body.data;
      expect(data.source).toBe('ai');

      // Check that quantum-computing-ui was dropped
      expect(data.droppedSkills).toContain('quantum-computing-ui');
      const skillNames = data.card.skills.map((s) => s.name);
      expect(skillNames).not.toContain('quantum-computing-ui');
      expect(skillNames).toContain('figma');
    });
  });
});

