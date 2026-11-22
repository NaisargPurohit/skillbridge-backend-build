import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Project } from '../../src/models/Project.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { signToken } from '../../src/services/authService.js';

describe('Integration: Premium Match Full Breakdown (/api/projects/:id/match/full)', () => {
  let mongoServer;
  let app;

  let requesterUser;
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

    // 1. Requester & verified organisation
    requesterUser = await User.create({
      name: 'Campus Requester',
      email: 'requester@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'requester',
    });

    requesterOrg = await Organisation.create({
      ownerId: requesterUser._id,
      name: 'Engineering Lab',
      type: 'department',
      contactEmail: 'engg.lab@campus.edu',
      verificationStatus: 'verified',
    });

    // 2. Free student (no premium)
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
      skills: [{ name: 'python', level: 3 }],
      weeklyHours: 10,
      ratingCount: 5,
      ratingAvg: 4.8,
      onTimeRate: 100,
      sdgInterests: [9],
      interests: ['robotics'],
    });

    // 3. Premium student (active premium pass)
    premiumStudent = await User.create({
      name: 'Premium Student',
      email: 'premium.student@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
      premiumUntil: new Date(Date.now() + 30 * 24 * 3600 * 1000), // 30 days active
    });
    premiumStudentToken = signToken(premiumStudent);

    await StudentProfile.create({
      userId: premiumStudent._id,
      skills: [
        { name: 'figma', level: 4 },
        { name: 'html-css', level: 1 },
      ],
      weeklyHours: 5,
      ratingCount: 4,
      ratingAvg: 4.0,
      onTimeRate: 80,
      sdgInterests: [13],
      interests: [],
    });

    // 4. Published project
    publishedProject = await Project.create({
      orgId: requesterOrg._id,
      createdBy: requesterUser._id,
      status: 'Published',
      title: 'Autonomous Drone Navigation',
      description: 'Design and prototype flight controller UI',
      scopeCard: {
        title: 'Autonomous Drone Navigation',
        deliverable: 'Interactive Figma design and HTML prototype',
        acceptanceCriteria: ['Valid UI components', 'Responsive layout'],
        skills: [
          { name: 'figma', level: 2, weight: 2 },
          { name: 'html-css', level: 2, weight: 1 },
          { name: 'javascript', level: 3, weight: 1 },
        ],
        effortHours: 15,
        dueDate: new Date(Date.now() + 7 * 24 * 3600 * 1000), // 7 days from now
        compensation: 'volunteer',
        sdgTags: [13],
      },
    });
  });

  describe('Premium Gating', () => {
    test('free student is blocked with 403 PREMIUM_REQUIRED and pricing details', async () => {
      const res = await request(app)
        .get(`/api/projects/${publishedProject._id}/match/full`)
        .set('Authorization', `Bearer ${freeStudentToken}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('PREMIUM_REQUIRED');
      expect(res.body.error.details).toHaveProperty('feature', 'explainable_match');
      expect(res.body.error.details).toHaveProperty('plans');
      expect(Array.isArray(res.body.error.details.plans)).toBe(true);
    });

    test('premium student gets 200 OK with full breakdown, simulation and friendly text', async () => {
      const res = await request(app)
        .get(`/api/projects/${publishedProject._id}/match/full`)
        .set('Authorization', `Bearer ${premiumStudentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const data = res.body.data;
      expect(data).toHaveProperty('total');
      expect(typeof data.total).toBe('number');

      // Every component with score, weight, and details
      expect(data.components).toHaveProperty('skill');
      expect(data.components.skill).toHaveProperty('score');
      expect(data.components.skill).toHaveProperty('weight');
      expect(data.components.skill.details).toHaveProperty('matched');
      expect(data.components.skill.details).toHaveProperty('missing');

      // Matched and missing skills with levels
      expect(Array.isArray(data.components.skill.details.matched)).toBe(true);
      expect(data.components.skill.details.matched[0]).toHaveProperty('studentLevel');
      expect(data.components.skill.details.matched[0]).toHaveProperty('requiredLevel');

      expect(Array.isArray(data.components.skill.details.missing)).toBe(true);
      expect(data.components.skill.details.missing[0]).toHaveProperty('requiredLevel');

      // Availability numbers (hours needed vs available)
      expect(data.components).toHaveProperty('availability');
      expect(data.components.availability.details).toHaveProperty('weeklyHours');
      expect(data.components.availability.details).toHaveProperty('requiredWeeklyHours');

      // Reliability inputs
      expect(data.components).toHaveProperty('reliability');
      expect(data.components.reliability.details).toHaveProperty('ratingAvg');
      expect(data.components.reliability.details).toHaveProperty('ratingCount');
      expect(data.components.reliability.details).toHaveProperty('onTimeRate');

      // Simulated improvements
      expect(Array.isArray(data.improvements)).toBe(true);
      expect(data.improvements.length).toBeGreaterThan(0);
      expect(data.improvements[0]).toHaveProperty('gain');

      // Friendly text and source
      expect(data).toHaveProperty('friendlyText');
      expect(['ai', 'template']).toContain(data.textSource);
    });
  });

  describe('Free Preview Endpoint Gating', () => {
    test('the free preview endpoint is unchanged and accessible by free students without premium pass', async () => {
      const res = await request(app)
        .get(`/api/projects/${publishedProject._id}/match`)
        .set('Authorization', `Bearer ${freeStudentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('total');
      expect(res.body.data).toHaveProperty('reason');
      // Does not contain full details
      expect(res.body.data.components).toBeUndefined();
      expect(res.body.data.improvements).toBeUndefined();
    });
  });
});
