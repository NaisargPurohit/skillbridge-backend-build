import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Project } from '../../src/models/Project.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { Application } from '../../src/models/Application.js';
import { ActivityDay } from '../../src/models/ActivityDay.js';
import { signToken } from '../../src/services/authService.js';
import { istDateString } from '../../src/utils/time.js';

describe('Integration: Match Engine and Match Previews', () => {
  let mongoServer;
  let app;

  let requesterUser;
  let requesterToken;
  let requesterOrg;

  let studentUser;
  let studentToken;
  let studentProfile;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await mongoose.connect(uri);

    await User.init();
    await Organisation.init();
    await Project.init();
    await StudentProfile.init();
    await Application.init();
    await ActivityDay.init();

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
    await ActivityDay.deleteMany({});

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
      name: 'Campus Innovation Lab',
      type: 'department',
      status: 'verified',
      contactEmail: 'lab@campus.edu',
    });

    // 2. Student user with 2-3 skills
    studentUser = await User.create({
      name: 'Sam Student',
      email: 'sam@student.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
    });
    studentToken = signToken(studentUser);

    studentProfile = await StudentProfile.create({
      userId: studentUser._id,
      bio: 'Junior web developer proficient in React and JavaScript.',
      skills: [
        { name: 'react', level: 3 },
        { name: 'javascript', level: 2 },
      ],
      weeklyHours: 15,
      ratingAvg: 4.5,
      ratingCount: 5,
      onTimeRate: 100,
      sdgInterests: [4],
      interests: ['web'],
    });

    // Log 15 active days in the last 30 days
    const today = new Date();
    for (let i = 0; i < 15; i++) {
      const d = new Date(today.getTime() - i * 24 * 3600 * 1000);
      await ActivityDay.create({
        userId: studentUser._id,
        date: istDateString(d),
        count: 1,
      });
    }
  });

  describe('1. GET /api/projects/matches', () => {
    test('returns at most 3 tasks with preview and summary, excluding applied tasks and non-matching tasks', async () => {
      const futureDue = new Date(Date.now() + 14 * 24 * 3600 * 1000);

      // Task 1: Needs React (level 2), JavaScript (level 2), and Node.js (level 2 - student lacks)
      await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        publishedAt: new Date(Date.now() - 1000),
        scopeCard: {
          title: 'Fullstack Portal Feature',
          summary: 'Build fullstack dashboard with react and node.',
          deliverable: 'Tested pull request',
          acceptanceCriteria: ['Unit tests pass', 'Linting passes'],
          skills: [
            { name: 'react', level: 2, weight: 2 },
            { name: 'javascript', level: 2, weight: 1 },
            { name: 'node-js', level: 2, weight: 1 },
          ],
          effortHours: 10,
          dueDate: futureDue,
          compensation: 'volunteer',
          sdgTags: [4],
        },
      });

      // Task 2: Needs React only
      await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        publishedAt: new Date(Date.now() - 2000),
        scopeCard: {
          title: 'Frontend Component Library',
          summary: 'Build reusable UI components in React.',
          deliverable: 'Component library repo',
          acceptanceCriteria: ['Storybook stories', 'Accessibility check'],
          skills: [{ name: 'react', level: 2, weight: 1 }],
          effortHours: 8,
          dueDate: futureDue,
          compensation: 'volunteer',
          sdgTags: [4],
        },
      });

      // Task 3: Needs JavaScript only
      await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        publishedAt: new Date(Date.now() - 3000),
        scopeCard: {
          title: 'JS Utility Suite',
          summary: 'Write utility functions in plain JavaScript.',
          deliverable: 'JS library',
          acceptanceCriteria: ['Full unit test coverage', 'Clean code'],
          skills: [{ name: 'javascript', level: 2, weight: 1 }],
          effortHours: 6,
          dueDate: futureDue,
          compensation: 'volunteer',
        },
      });

      // Task 4: Needs React, but student ALREADY APPLIED to it!
      const task4 = await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        publishedAt: new Date(Date.now() - 500),
        scopeCard: {
          title: 'Applied React Task',
          summary: 'Student already applied to this one.',
          deliverable: 'Feature branch',
          acceptanceCriteria: ['Criterion 1', 'Criterion 2'],
          skills: [{ name: 'react', level: 2, weight: 1 }],
          effortHours: 5,
          dueDate: futureDue,
          compensation: 'volunteer',
        },
      });
      await Application.create({
        projectId: task4._id,
        studentId: studentUser._id,
        status: 'applied',
      });

      // Task 5: Needs Python only (no common skills with student)
      await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        publishedAt: new Date(Date.now() - 400),
        scopeCard: {
          title: 'Data Extraction with Python',
          summary: 'Python pipeline.',
          deliverable: 'Script',
          acceptanceCriteria: ['Run clean', 'Format JSON'],
          skills: [{ name: 'python', level: 3, weight: 1 }],
          effortHours: 10,
          dueDate: futureDue,
          compensation: 'volunteer',
        },
      });

      // Task 6: A 4th matching task to verify capping at 3
      await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        publishedAt: new Date(Date.now() - 4000),
        scopeCard: {
          title: 'Fourth Matching Task',
          summary: 'React and JS task.',
          deliverable: 'Code',
          acceptanceCriteria: ['Code review', 'CI green'],
          skills: [{ name: 'react', level: 3, weight: 1 }],
          effortHours: 12,
          dueDate: futureDue,
          compensation: 'volunteer',
        },
      });

      const res = await request(app)
        .get('/api/projects/matches')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);

      const matches = res.body.data;
      // At most 3 tasks returned
      expect(matches.length).toBeLessThanOrEqual(3);
      expect(matches.length).toBe(3);

      // Verify task 4 (already applied) is NOT included
      const matchIds = matches.map((m) => m.id);
      expect(matchIds).not.toContain(task4._id.toString());

      // Each match must have a total and one reason, and task summary fields
      for (const item of matches) {
        expect(typeof item.total).toBe('number');
        expect(item.total).toBeGreaterThanOrEqual(0);
        expect(item.total).toBeLessThanOrEqual(100);
        expect(typeof item.reason).toBe('string');
        expect(item.reason.length).toBeGreaterThan(0);
        expect(item).toHaveProperty('title');
        expect(item).toHaveProperty('summary');
        expect(item).toHaveProperty('skills');
        expect(item).toHaveProperty('organisation');
        expect(item.organisation.name).toBe('Campus Innovation Lab');
      }

      // Verify sorted by score descending
      expect(matches[0].total).toBeGreaterThanOrEqual(matches[1].total);
      expect(matches[1].total).toBeGreaterThanOrEqual(matches[2].total);
    });

    test('returns empty array when student has no skills in profile', async () => {
      studentProfile.skills = [];
      await studentProfile.save();

      const res = await request(app)
        .get('/api/projects/matches')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toEqual([]);
    });

    test('requester role cannot access /api/projects/matches (403 FORBIDDEN)', async () => {
      const res = await request(app)
        .get('/api/projects/matches')
        .set('Authorization', `Bearer ${requesterToken}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('2. GET /api/projects/:id/match', () => {
    test('returns preview for one task and reason names real matched and missing skills', async () => {
      const futureDue = new Date(Date.now() + 10 * 24 * 3600 * 1000);

      const mixedTask = await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        publishedAt: new Date(),
        scopeCard: {
          title: 'Fullstack Micro-service',
          summary: 'Needs React, JS, and Node.js',
          deliverable: 'Service code',
          acceptanceCriteria: ['Tests pass', 'Docker container'],
          skills: [
            { name: 'react', level: 2, weight: 2 },
            { name: 'javascript', level: 2, weight: 1 },
            { name: 'node-js', level: 2, weight: 1 },
          ],
          effortHours: 10,
          dueDate: futureDue,
          compensation: 'volunteer',
          sdgTags: [4],
        },
      });

      const res = await request(app)
        .get(`/api/projects/${mixedTask._id}/match`)
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('total');
      expect(res.body.data).toHaveProperty('reason');

      const { total, reason } = res.body.data;
      expect(typeof total).toBe('number');
      expect(total).toBeGreaterThan(0);

      // The reason names real matched and missing skills
      expect(reason).toContain('react');
      expect(reason).toContain('javascript');
      expect(reason).toContain('node-js');
      expect(reason).toContain('missing node-js');
    });

    test('returns 404 for non-existent project', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const res = await request(app)
        .get(`/api/projects/${fakeId}/match`)
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('PROJECT_NOT_FOUND');
    });

    test('returns 403 when trying to preview match on draft project', async () => {
      const draftTask = await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Draft',
        scopeCard: {
          title: 'Draft Task',
          summary: 'In progress',
        },
      });

      const res = await request(app)
        .get(`/api/projects/${draftTask._id}/match`)
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });
  });
});
