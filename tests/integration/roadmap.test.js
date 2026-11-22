import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Project } from '../../src/models/Project.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { signToken } from '../../src/services/authService.js';

describe('Integration: AI Skill Gap Roadmap (POST /api/ai/roadmap)', () => {
  let mongoServer;
  let app;

  let requesterUser;
  let requesterOrg;

  let freeStudent;
  let freeStudentToken;

  let premiumStudent;
  let premiumStudentToken;

  let moderatorUser;
  let moderatorToken;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await mongoose.connect(uri);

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

    // Requester & org
    requesterUser = await User.create({
      name: 'Requester Admin',
      email: 'requester@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'requester',
    });

    requesterOrg = await Organisation.create({
      ownerId: requesterUser._id,
      name: 'Design Department',
      type: 'department',
      contactEmail: 'design@campus.edu',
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

    // Premium student (pass active for 10 days)
    premiumStudent = await User.create({
      name: 'Premium Student',
      email: 'premium@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
      premiumUntil: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
    });
    premiumStudentToken = signToken(premiumStudent);

    // Moderator
    moderatorUser = await User.create({
      name: 'Campus Moderator',
      email: 'mod@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'moderator',
    });
    moderatorToken = signToken(moderatorUser);

    // Profile for premium student: has figma (level 1)
    await StudentProfile.create({
      userId: premiumStudent._id,
      bio: 'Design student building skills',
      skills: [{ name: 'figma', level: 1 }],
      weeklyHours: 10,
    });
  });

  describe('Gating and Authorization', () => {
    it('returns 401 when unauthenticated', async () => {
      const res = await request(app).post('/api/ai/roadmap');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('returns 403 when user is not a student', async () => {
      const requesterToken = signToken(requesterUser);
      const res = await request(app)
        .post('/api/ai/roadmap')
        .set('Authorization', `Bearer ${requesterToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('returns 403 when moderator attempts to access student-only roadmap', async () => {
      const res = await request(app)
        .post('/api/ai/roadmap')
        .set('Authorization', `Bearer ${moderatorToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('returns 403 PREMIUM_REQUIRED when student has no active premium pass', async () => {
      const res = await request(app)
        .post('/api/ai/roadmap')
        .set('Authorization', `Bearer ${freeStudentToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('PREMIUM_REQUIRED');
      expect(res.body.error.details.feature).toBe('roadmap');
    });

    it('allows access to premium student', async () => {
      const res = await request(app)
        .post('/api/ai/roadmap')
        .set('Authorization', `Bearer ${premiumStudentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('gaps');
      expect(res.body.data).toHaveProperty('summary');
      expect(res.body.data).toHaveProperty('source');
    });
  });

  describe('Exclusion of Invisible Tasks and Real Gaps', () => {
    it('only considers visible Published tasks and excludes Draft, Closed, or removed tasks', async () => {
      const inTwoDays = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);

      // 1. Visible Published task needing figma level 2 (stepping stone for level 1 student)
      const visiblePublished1 = await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        title: 'Mobile UI Wireframes',
        removed: false,
        publishedAt: new Date(),
        scopeCard: {
          title: 'Mobile UI Wireframes',
          summary: 'Wireframe student portal',
          deliverable: 'Figma wireframes',
          acceptanceCriteria: ['All screens complete'],
          dueDate: inTwoDays,
          effortHours: 10,
          skills: [{ name: 'figma', level: 2 }],
        },
      });

      // 2. Visible Published task needing python level 1 (stepping stone for level 0 student)
      const visiblePublished2 = await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        title: 'Python Automation Script',
        removed: false,
        publishedAt: new Date(),
        scopeCard: {
          title: 'Python Automation Script',
          summary: 'Script to process csv data',
          deliverable: 'Python script',
          acceptanceCriteria: ['Runs cleanly'],
          dueDate: inTwoDays,
          effortHours: 15,
          skills: [{ name: 'python', level: 1 }],
        },
      });

      // 3. Draft task needing figma level 4 (invisible - should be ignored)
      await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Draft',
        title: 'Draft Task Hidden',
        removed: false,
        scopeCard: {
          title: 'Draft Task Hidden',
          summary: 'Summary',
          deliverable: 'Deliverable',
          acceptanceCriteria: ['Criteria'],
          dueDate: inTwoDays,
          effortHours: 5,
          skills: [{ name: 'figma', level: 4 }],
        },
      });

      // 4. Closed task needing figma level 3 (invisible - should be ignored)
      await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Closed',
        title: 'Closed Task Hidden',
        removed: false,
        scopeCard: {
          title: 'Closed Task Hidden',
          summary: 'Summary',
          deliverable: 'Deliverable',
          acceptanceCriteria: ['Criteria'],
          dueDate: inTwoDays,
          effortHours: 5,
          skills: [{ name: 'figma', level: 3 }],
        },
      });

      // 5. Removed Published task (invisible - should be ignored)
      await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        title: 'Removed Task Hidden',
        removed: true,
        scopeCard: {
          title: 'Removed Task Hidden',
          summary: 'Summary',
          deliverable: 'Deliverable',
          acceptanceCriteria: ['Criteria'],
          dueDate: inTwoDays,
          effortHours: 5,
          skills: [{ name: 'figma', level: 2 }],
        },
      });

      const res = await request(app)
        .post('/api/ai/roadmap')
        .set('Authorization', `Bearer ${premiumStudentToken}`);

      expect(res.status).toBe(200);
      const { gaps, summary, source } = res.body.data;

      expect(gaps).toHaveLength(2);

      // Figma gap: demanded only by visiblePublished1 (demandCount 1)
      const figmaGap = gaps.find((g) => g.skill === 'figma');
      expect(figmaGap).toBeDefined();
      expect(figmaGap.currentLevel).toBe(1);
      expect(figmaGap.targetLevel).toBe(2);
      expect(figmaGap.demandCount).toBe(1);
      expect(figmaGap.stepTasks).toHaveLength(1);
      expect(figmaGap.stepTasks[0].projectId).toBe(visiblePublished1._id.toString());
      expect(figmaGap.stepTasks[0].title).toBe('Mobile UI Wireframes');

      // Python gap: demanded only by visiblePublished2
      const pythonGap = gaps.find((g) => g.skill === 'python');
      expect(pythonGap).toBeDefined();
      expect(pythonGap.currentLevel).toBe(0);
      expect(pythonGap.targetLevel).toBe(1);
      expect(pythonGap.demandCount).toBe(1);
      expect(pythonGap.stepTasks).toHaveLength(1);
      expect(pythonGap.stepTasks[0].projectId).toBe(visiblePublished2._id.toString());

      expect(typeof summary).toBe('string');
      expect(['ai', 'template']).toContain(source);
    });
  });

  describe('Summary Guard and Fallback Handling', () => {
    it('discards AI output and falls back to template when AI invents disallowed skills', async () => {
      const inTwoDays = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);

      await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        title: 'Figma Icon Kit',
        removed: false,
        publishedAt: new Date(),
        scopeCard: {
          title: 'Figma Icon Kit',
          summary: 'Icon set',
          deliverable: 'Vector icons',
          acceptanceCriteria: ['10 icons'],
          dueDate: inTwoDays,
          effortHours: 5,
          skills: [{ name: 'figma', level: 2 }],
        },
      });

      // Provider that outputs an unapproved skill from controlled vocabulary ('python')
      const mockInventProvider = {
        generate: async () => ({
          text: 'You should master python and machine-learning-basics to succeed. Take on new tasks daily. Good luck on your path.',
          usage: { promptTokens: 10, completionTokens: 10 },
          provider: 'mock',
          model: 'mock',
        }),
      };

      const res = await request(app)
        .post('/api/ai/roadmap')
        .set('Authorization', `Bearer ${premiumStudentToken}`)
        .send({ providerOverride: mockInventProvider });

      expect(res.status).toBe(200);
      expect(res.body.data.source).toBe('template');
      expect(res.body.data.summary).toContain('figma');
      expect(res.body.data.summary).not.toContain('machine-learning-basics');
    });

    it('falls back to template when LLM gateway fails', async () => {
      const inTwoDays = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);

      await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        title: 'Figma Icon Kit',
        removed: false,
        publishedAt: new Date(),
        scopeCard: {
          title: 'Figma Icon Kit',
          summary: 'Icon set',
          deliverable: 'Vector icons',
          acceptanceCriteria: ['10 icons'],
          dueDate: inTwoDays,
          effortHours: 5,
          skills: [{ name: 'figma', level: 2 }],
        },
      });

      const mockFailProvider = {
        generate: async () => {
          throw new Error('503 AI_UNAVAILABLE');
        },
      };

      const res = await request(app)
        .post('/api/ai/roadmap')
        .set('Authorization', `Bearer ${premiumStudentToken}`)
        .send({ providerOverride: mockFailProvider });

      expect(res.status).toBe(200);
      expect(res.body.data.source).toBe('template');
      expect(res.body.data.summary).toContain('figma');
    });
  });
});
