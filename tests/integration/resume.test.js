import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Project } from '../../src/models/Project.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { signToken } from '../../src/services/authService.js';
import { DISCLAIMER } from '../../src/services/resumeService.js';

describe('Integration: AI Resume and LinkedIn Generator (POST /api/ai/resume)', () => {
  let mongoServer;
  let app;

  let requesterUser;
  let requesterOrg;

  let freeStudent;
  let freeStudentToken;

  let premiumStudent;
  let premiumStudentToken;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());

    await User.init();
    await Organisation.init();
    await Project.init();
    await StudentProfile.init();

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
    await StudentProfile.deleteMany({});

    // Requester
    requesterUser = await User.create({
      name: 'Requester Boss',
      email: 'requester@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'requester',
    });

    requesterOrg = await Organisation.create({
      ownerId: requesterUser._id,
      name: 'Campus Media Cell',
      type: 'department',
      contactEmail: 'media@campus.edu',
      verificationStatus: 'verified',
    });

    // Free student
    freeStudent = await User.create({
      name: 'Free Student',
      email: 'free@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
    });
    freeStudentToken = signToken(freeStudent);

    // Premium student
    premiumStudent = await User.create({
      name: 'Premium Student',
      email: 'premium@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
      premiumUntil: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
    });
    premiumStudentToken = signToken(premiumStudent);

    await StudentProfile.create({
      userId: premiumStudent._id,
      bio: 'Enthusiastic student designer',
      skills: [{ name: 'figma', level: 2 }],
    });

    await StudentProfile.create({
      userId: freeStudent._id,
      bio: 'Free student profile',
      skills: [{ name: 'python', level: 1 }],
    });
  });

  describe('Gating and Input Validation', () => {
    it('returns 401 when unauthenticated', async () => {
      const res = await request(app).post('/api/ai/resume').send({ style: 'resume' });
      expect(res.status).toBe(401);
    });

    it('returns 403 when user is not a student', async () => {
      const reqToken = signToken(requesterUser);
      const res = await request(app)
        .post('/api/ai/resume')
        .set('Authorization', `Bearer ${reqToken}`)
        .send({ style: 'resume' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('returns 403 PREMIUM_REQUIRED when student has no active premium pass', async () => {
      const res = await request(app)
        .post('/api/ai/resume')
        .set('Authorization', `Bearer ${freeStudentToken}`)
        .send({ style: 'resume' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('PREMIUM_REQUIRED');
      expect(res.body.error.details.feature).toBe('resume');
    });

    it('returns 400 when style is invalid or missing', async () => {
      const res = await request(app)
        .post('/api/ai/resume')
        .set('Authorization', `Bearer ${premiumStudentToken}`)
        .send({ style: 'twitter' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('No Verified Work Case', () => {
    it('returns 409 NO_VERIFIED_WORK with helpful message when student has 0 completed tasks', async () => {
      const res = await request(app)
        .post('/api/ai/resume')
        .set('Authorization', `Bearer ${premiumStudentToken}`)
        .send({ style: 'resume' });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('NO_VERIFIED_WORK');
      expect(res.body.error.message).toContain('No verified completed tasks found');
    });
  });

  describe('Successful Draft Generation with Guard and Fallback', () => {
    beforeEach(async () => {
      // Create verified Accepted task
      await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        assignedTo: premiumStudent._id,
        status: 'Accepted',
        title: 'Festival Event Poster and Branding',
        scopeCard: {
          title: 'Festival Event Poster and Branding',
          summary: 'Poster design',
          deliverable: 'Figma files and PDF poster',
          acceptanceCriteria: ['All assets delivered'],
          dueDate: new Date(),
          effortHours: 12,
          skills: [{ name: 'figma', level: 2 }],
        },
      });
    });

    it('generates resume draft in bullet points matching facts', async () => {
      const res = await request(app)
        .post('/api/ai/resume')
        .set('Authorization', `Bearer ${premiumStudentToken}`)
        .send({ style: 'resume' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const { draft, factsUsed, source, disclaimer } = res.body.data;
      expect(typeof draft).toBe('string');
      expect(draft).toContain('•');
      expect(factsUsed.taskCount).toBe(1);
      expect(factsUsed.hours).toBe(12);
      expect(factsUsed.organisations).toContain('Campus Media Cell');
      expect(factsUsed.skills).toContain('figma');
      expect(['ai', 'template']).toContain(source);
      expect(disclaimer).toBe(DISCLAIMER);
    });

    it('generates linkedin draft in a short paragraph matching facts', async () => {
      const res = await request(app)
        .post('/api/ai/resume')
        .set('Authorization', `Bearer ${premiumStudentToken}`)
        .send({ style: 'linkedin' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const { draft, factsUsed, source, disclaimer } = res.body.data;
      expect(typeof draft).toBe('string');
      expect(draft).not.toContain('•');
      expect(factsUsed.taskCount).toBe(1);
      expect(factsUsed.hours).toBe(12);
      expect(['ai', 'template']).toContain(source);
      expect(disclaimer).toBe(DISCLAIMER);
    });

    it('rejects invented numbers from AI and returns template draft', async () => {
      const mockInventNumberProvider = {
        name: 'invent_number',
        adapter: {
          generate: async () => ({
            text: 'Completed 99 projects with 500 hours of design work.',
            usage: { promptTokens: 10, completionTokens: 10 },
          }),
        },
      };

      const res = await request(app)
        .post('/api/ai/resume')
        .set('Authorization', `Bearer ${premiumStudentToken}`)
        .send({ style: 'resume', providerOverride: mockInventNumberProvider });

      expect(res.status).toBe(200);
      expect(res.body.data.source).toBe('template');
      expect(res.body.data.draft).toContain('Completed 1 verified project');
      expect(res.body.data.draft).not.toContain('99');
    });

    it('rejects invented organisations from AI and returns template draft', async () => {
      const mockInventOrgProvider = {
        name: 'invent_org',
        adapter: {
          generate: async () => ({
            text: 'Completed verified work for Google and TechCorp with great results.',
            usage: { promptTokens: 10, completionTokens: 10 },
          }),
        },
      };

      const res = await request(app)
        .post('/api/ai/resume')
        .set('Authorization', `Bearer ${premiumStudentToken}`)
        .send({ style: 'resume', providerOverride: mockInventOrgProvider });

      expect(res.status).toBe(200);
      expect(res.body.data.source).toBe('template');
      expect(res.body.data.draft).toContain('Campus Media Cell');
      expect(res.body.data.draft).not.toContain('Google');
    });

    it('falls back to template draft when LLM gateway fails', async () => {
      const mockFailProvider = {
        name: 'failing',
        adapter: {
          generate: async () => {
            throw new Error('503 AI_UNAVAILABLE');
          },
        },
      };

      const res = await request(app)
        .post('/api/ai/resume')
        .set('Authorization', `Bearer ${premiumStudentToken}`)
        .send({ style: 'resume', providerOverride: mockFailProvider });

      expect(res.status).toBe(200);
      expect(res.body.data.source).toBe('template');
      expect(res.body.data.draft).toContain('Completed 1 verified project');
    });
  });
});
