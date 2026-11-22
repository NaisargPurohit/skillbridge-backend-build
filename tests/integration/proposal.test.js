import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Project } from '../../src/models/Project.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { Application } from '../../src/models/Application.js';
import { signToken } from '../../src/services/authService.js';

describe('Integration: AI Proposal Helper (POST /api/ai/proposal)', () => {
  let mongoServer;
  let app;

  let requesterUser;
  let requesterToken;
  let requesterOrg;

  let freeStudent;
  let freeStudentToken;

  let premiumStudent;
  let premiumStudentToken;

  let publishedProject;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await mongoose.connect(uri);

    await User.init();
    await Organisation.init();
    await Project.init();
    await StudentProfile.init();
    await Application.init();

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
    await Application.deleteMany({});

    // 1. Requester & verified organisation
    requesterUser = await User.create({
      name: 'Campus Requester',
      email: 'requester@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'requester',
    });
    requesterToken = signToken(requesterUser);

    requesterOrg = await Organisation.create({
      ownerId: requesterUser._id,
      name: 'Design Department',
      type: 'department',
      contactEmail: 'design.dept@campus.edu',
      verificationStatus: 'verified',
    });

    // 2. Free student
    freeStudent = await User.create({
      name: 'Free Student',
      email: 'free.student@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
      premiumUntil: null,
    });
    freeStudentToken = signToken(freeStudent);

    await StudentProfile.create({
      userId: freeStudent._id,
      skills: [{ name: 'python', level: 2 }],
      weeklyHours: 10,
    });

    // 3. Premium student
    premiumStudent = await User.create({
      name: 'Premium Student',
      email: 'premium.student@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
      premiumUntil: new Date(Date.now() + 30 * 24 * 3600 * 1000), // active
    });
    premiumStudentToken = signToken(premiumStudent);

    await StudentProfile.create({
      userId: premiumStudent._id,
      skills: [
        { name: 'figma', level: 3 },
        { name: 'html-css', level: 2 },
      ],
      bio: 'Enthusiastic front-end design student.',
      weeklyHours: 10,
    });

    // 4. Published project
    publishedProject = await Project.create({
      orgId: requesterOrg._id,
      createdBy: requesterUser._id,
      status: 'Published',
      title: 'Autonomous Drone Navigation Dashboard',
      description: 'Build responsive design components',
      scopeCard: {
        title: 'Autonomous Drone Navigation Dashboard',
        deliverable: 'Figma dashboard components and clean layout',
        acceptanceCriteria: ['Valid components', 'Responsive desktop/mobile'],
        skills: [
          { name: 'figma', level: 2, weight: 2 },
          { name: 'html-css', level: 2, weight: 1 },
          { name: 'javascript', level: 3, weight: 1 },
        ],
        effortHours: 12,
        dueDate: new Date(Date.now() + 10 * 24 * 3600 * 1000),
        compensation: 'volunteer',
      },
    });
  });

  describe('Authorization & Premium Gating', () => {
    test('free student is rejected with 403 PREMIUM_REQUIRED and pricing plans', async () => {
      const res = await request(app)
        .post('/api/ai/proposal')
        .set('Authorization', `Bearer ${freeStudentToken}`)
        .send({ projectId: publishedProject._id.toString() });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('PREMIUM_REQUIRED');
      expect(res.body.error.details.feature).toBe('proposal_helper');
      expect(Array.isArray(res.body.error.details.plans)).toBe(true);
    });

    test('non-student role is rejected with 403 FORBIDDEN', async () => {
      const res = await request(app)
        .post('/api/ai/proposal')
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ projectId: publishedProject._id.toString() });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('Draft Generation & Validation Rules', () => {
    test('premium student generates valid proposal with mock provider', async () => {
      const res = await request(app)
        .post('/api/ai/proposal')
        .set('Authorization', `Bearer ${premiumStudentToken}`)
        .send({
          projectId: publishedProject._id.toString(),
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.source).toBe('ai');
      expect(res.body.data).toHaveProperty('draft');
      expect(res.body.data.disclaimer).toBe('AI-drafted. Review and edit before sending.');

      // Check word count limit <= 120
      const words = res.body.data.draft.trim().split(/\s+/).length;
      expect(words).toBeLessThanOrEqual(120);

      // Verify draft is never saved automatically to applications
      const apps = await Application.find({});
      expect(apps).toHaveLength(0);
    });

    test('catches an invented skill and falls back to template', async () => {
      const inventedProject = await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        title: 'Project with invent_skill_test',
        scopeCard: {
          title: 'Project with invent_skill_test',
          deliverable: 'Figma dashboard components',
          skills: [{ name: 'figma', level: 2 }],
          dueDate: new Date(Date.now() + 5 * 24 * 3600 * 1000),
        },
      });

      const res = await request(app)
        .post('/api/ai/proposal')
        .set('Authorization', `Bearer ${premiumStudentToken}`)
        .send({
          projectId: inventedProject._id.toString(),
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      // Fell back to deterministic template because python was invented
      expect(res.body.data.source).toBe('template');
      expect(res.body.data.draft).not.toContain('Python');
      expect(res.body.data.draft).toContain('Figma dashboard components');
      expect(res.body.data.disclaimer).toBe('AI-drafted. Review and edit before sending.');
    });

    test('falls back to deterministic template when gateway throws an error', async () => {
      const failingProject = await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        title: 'Project with fail_test',
        scopeCard: {
          title: 'Project with fail_test',
          deliverable: 'Special deliverable',
          skills: [{ name: 'figma', level: 2 }],
          dueDate: new Date(Date.now() + 5 * 24 * 3600 * 1000),
        },
      });

      const res = await request(app)
        .post('/api/ai/proposal')
        .set('Authorization', `Bearer ${premiumStudentToken}`)
        .send({
          projectId: failingProject._id.toString(),
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.source).toBe('template');
      expect(res.body.data.draft).toContain('Special deliverable');
      expect(res.body.data.disclaimer).toBe('AI-drafted. Review and edit before sending.');
    });
  });
});
