import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Project } from '../../src/models/Project.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { Application } from '../../src/models/Application.js';
import { signToken } from '../../src/services/authService.js';
import { clearGuards } from '../../src/services/applyGuards.js';
import { registerEarlyAccessGuard } from '../../src/services/visibility.js';
import { setClock, resetClock } from '../../src/utils/time.js';

describe('Integration: Early Access Window (Prompt 30)', () => {
  let mongoReplSet;
  let app;

  let requesterUser;
  let requesterToken;
  let requesterOrg;

  let studentPremium;
  let studentPremiumToken;

  let studentFree;
  let studentFreeToken;

  let baseTime;

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    const uri = mongoReplSet.getUri();
    await mongoose.connect(uri);

    await User.init();
    await Organisation.init();
    await Project.init();
    await StudentProfile.init();
    await Application.init();

    app = createApp();
  });

  afterAll(async () => {
    resetClock();
    clearGuards();
    await mongoose.disconnect();
    await mongoReplSet.stop();
  });

  beforeEach(async () => {
    resetClock();
    clearGuards();
    registerEarlyAccessGuard();

    await User.deleteMany({});
    await Organisation.deleteMany({});
    await Project.deleteMany({});
    await StudentProfile.deleteMany({});
    await Application.deleteMany({});

    baseTime = new Date('2026-11-20T10:00:00.000Z');
    setClock({ now: () => baseTime });

    // Requester with verified organisation
    requesterUser = await User.create({
      name: 'Faculty Requester',
      email: 'requester@test.edu',
      passwordHash: 'dummyhash123',
      role: 'requester',
    });
    requesterToken = signToken(requesterUser);

    requesterOrg = await Organisation.create({
      name: 'Design Department',
      ownerId: requesterUser._id,
      type: 'department',
      status: 'verified',
      contactEmail: 'design@test.edu',
      description: 'Department of Design',
    });

    // Premium student (pass valid for 7 days)
    studentPremium = await User.create({
      name: 'Alice Premium',
      email: 'alice@test.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
      coinBalance: 100,
      premiumUntil: new Date('2026-11-27T10:00:00.000Z'),
    });
    studentPremiumToken = signToken(studentPremium);
    await StudentProfile.create({
      userId: studentPremium._id,
      skills: [{ name: 'figma', level: 3 }, { name: 'react', level: 3 }],
      weeklyHours: 15,
      bio: 'Experienced UI/UX designer.',
    });

    // Free student (no premium pass)
    studentFree = await User.create({
      name: 'Bob Free',
      email: 'bob@test.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
      coinBalance: 50,
      premiumUntil: null,
    });
    studentFreeToken = signToken(studentFree);
    await StudentProfile.create({
      userId: studentFree._id,
      skills: [{ name: 'figma', level: 2 }, { name: 'react', level: 2 }],
      weeklyHours: 10,
      bio: 'Enthusiastic beginner designer.',
    });
  });

  describe('Publishing and visibleToAllAt Calculation', () => {
    it('sets visibleToAllAt = publishedAt + 6 hours for standard tasks', async () => {
      const draft = await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Draft',
        scopeCard: {
          title: 'Logo Redesign',
          summary: 'Redesign department club logo',
          deliverable: 'Vector SVG files',
          acceptanceCriteria: ['Scalable SVG', 'Dark mode variant'],
          skills: [{ name: 'figma', level: 2 }],
          effortHours: 6,
          compensation: 'volunteer',
          dueDate: new Date('2026-11-28T10:00:00.000Z'),
        },
      });

      const res = await request(app)
        .post(`/api/projects/${draft._id}/publish`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .expect(200);

      expect(res.body.success).toBe(true);
      const pubDate = new Date(res.body.data.publishedAt);
      const visDate = new Date(res.body.data.visibleToAllAt);

      expect(pubDate.getTime()).toBe(baseTime.getTime());
      // 6 hours later = 6 * 3600 * 1000 ms
      expect(visDate.getTime()).toBe(pubDate.getTime() + 6 * 3600 * 1000);
    });

    it('sets visibleToAllAt = publishedAt for urgent volunteer tasks', async () => {
      const draft = await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Draft',
        scopeCard: {
          title: 'Urgent Event Banner',
          summary: 'Design urgent event banner for symposium',
          deliverable: 'PNG and PDF banners',
          acceptanceCriteria: ['High resolution', 'Print ready'],
          skills: [{ name: 'figma', level: 2 }],
          effortHours: 4,
          compensation: 'volunteer',
          dueDate: new Date('2026-11-28T10:00:00.000Z'),
        },
      });

      const res = await request(app)
        .post(`/api/projects/${draft._id}/publish`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ isUrgent: true })
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data.isUrgent).toBe(true);
      const pubDate = new Date(res.body.data.publishedAt);
      const visDate = new Date(res.body.data.visibleToAllAt);

      // Immediately visible to all
      expect(visDate.getTime()).toBe(pubDate.getTime());
    });

    it('sets visibleToAllAt = publishedAt + 6h if urgent but paid (only urgent volunteer is immediate)', async () => {
      const draft = await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Draft',
        scopeCard: {
          title: 'Urgent Paid Poster',
          summary: 'Paid design poster',
          deliverable: 'Poster files',
          acceptanceCriteria: ['Crit 1', 'Crit 2'],
          skills: [{ name: 'figma', level: 2 }],
          effortHours: 5,
          compensation: 'paid',
          amountInr: 500,
          dueDate: new Date('2026-11-28T10:00:00.000Z'),
        },
      });

      const res = await request(app)
        .post(`/api/projects/${draft._id}/publish`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ isUrgent: true })
        .expect(200);

      expect(res.body.success).toBe(true);
      const pubDate = new Date(res.body.data.publishedAt);
      const visDate = new Date(res.body.data.visibleToAllAt);

      expect(visDate.getTime()).toBe(pubDate.getTime() + 6 * 3600 * 1000);
    });
  });

  describe('Search & Matches Visibility', () => {
    let standardProject;
    let urgentVolunteerProject;

    beforeEach(async () => {
      // 1. Standard project: visibleToAllAt = baseTime + 6h
      standardProject = await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        publishedAt: baseTime,
        visibleToAllAt: new Date(baseTime.getTime() + 6 * 3600 * 1000),
        isUrgent: false,
        scopeCard: {
          title: 'Standard Figma Task',
          summary: 'Build prototypes in Figma',
          deliverable: 'Figma file',
          acceptanceCriteria: ['Interactive prototype'],
          skills: [{ name: 'figma', level: 2 }],
          effortHours: 5,
          compensation: 'volunteer',
          dueDate: new Date(baseTime.getTime() + 7 * 24 * 3600 * 1000),
        },
      });

      // 2. Urgent volunteer project: visibleToAllAt = baseTime
      urgentVolunteerProject = await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        publishedAt: baseTime,
        visibleToAllAt: baseTime,
        isUrgent: true,
        scopeCard: {
          title: 'Urgent Volunteer Task',
          summary: 'Urgent campus flyer',
          deliverable: 'Flyer design',
          acceptanceCriteria: ['Print PDF'],
          skills: [{ name: 'figma', level: 1 }],
          effortHours: 2,
          compensation: 'volunteer',
          dueDate: new Date(baseTime.getTime() + 7 * 24 * 3600 * 1000),
        },
      });
    });

    it('premium sees both immediately with earlyAccess badge on early task', async () => {
      const res = await request(app)
        .get('/api/projects')
        .set('Authorization', `Bearer ${studentPremiumToken}`)
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data.items).toHaveLength(2);

      const stdItem = res.body.data.items.find((i) => i.id === standardProject._id.toString());
      expect(stdItem).toBeDefined();
      expect(stdItem.earlyAccess).toBe(true);
      expect(stdItem.visibleToAllAt).toBeTruthy();

      const urgentItem = res.body.data.items.find((i) => i.id === urgentVolunteerProject._id.toString());
      expect(urgentItem).toBeDefined();
      expect(urgentItem.earlyAccess).toBe(false);
    });

    it('free user does not see standard task until time passes (injected clock)', async () => {
      // 1. At baseTime (0h): free user only sees urgent volunteer task
      const resBefore = await request(app)
        .get('/api/projects')
        .set('Authorization', `Bearer ${studentFreeToken}`)
        .expect(200);

      expect(resBefore.body.success).toBe(true);
      expect(resBefore.body.data.items).toHaveLength(1);
      expect(resBefore.body.data.items[0].id).toBe(urgentVolunteerProject._id.toString());

      // 2. Advance clock by 3 hours: still in early access window
      setClock({ now: () => new Date(baseTime.getTime() + 3 * 3600 * 1000) });
      const resMid = await request(app)
        .get('/api/projects')
        .set('Authorization', `Bearer ${studentFreeToken}`)
        .expect(200);

      expect(resMid.body.data.items).toHaveLength(1);

      // 3. Advance clock past 6 hours (6h + 1m): standard task is now visible to all!
      setClock({ now: () => new Date(baseTime.getTime() + (6 * 3600 + 60) * 1000) });
      const resAfter = await request(app)
        .get('/api/projects')
        .set('Authorization', `Bearer ${studentFreeToken}`)
        .expect(200);

      expect(resAfter.body.data.items).toHaveLength(2);
      const stdAfter = resAfter.body.data.items.find((i) => i.id === standardProject._id.toString());
      expect(stdAfter).toBeDefined();
      expect(stdAfter.earlyAccess).toBe(false);
    });

    it('match queries hide early access tasks from free users', async () => {
      // Free student calls /api/projects/matches
      const resFree = await request(app)
        .get('/api/projects/matches')
        .set('Authorization', `Bearer ${studentFreeToken}`)
        .expect(200);

      // Only urgent task is visible
      const returnedIds = resFree.body.data.map((m) => m.id);
      expect(returnedIds).not.toContain(standardProject._id.toString());
      expect(returnedIds).toContain(urgentVolunteerProject._id.toString());

      // Premium student sees standard task with earlyAccess: true
      const resPrem = await request(app)
        .get('/api/projects/matches')
        .set('Authorization', `Bearer ${studentPremiumToken}`)
        .expect(200);

      const premStd = resPrem.body.data.find((m) => m.id === standardProject._id.toString());
      expect(premStd).toBeDefined();
      expect(premStd.earlyAccess).toBe(true);
    });
  });

  describe('Detail Endpoint and Apply Guard', () => {
    let standardProject;

    beforeEach(async () => {
      standardProject = await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        publishedAt: baseTime,
        visibleToAllAt: new Date(baseTime.getTime() + 6 * 3600 * 1000),
        isUrgent: false,
        scopeCard: {
          title: 'Secret Early Access Project',
          summary: 'Confidential project details',
          deliverable: 'Prototype',
          acceptanceCriteria: ['Valid prototype'],
          skills: [{ name: 'figma', level: 2 }],
          effortHours: 10,
          compensation: 'volunteer',
          dueDate: new Date(baseTime.getTime() + 7 * 24 * 3600 * 1000),
        },
      });
    });

    it('direct URL access by a free user returns 404 before the time', async () => {
      const res = await request(app)
        .get(`/api/projects/${standardProject._id}`)
        .set('Authorization', `Bearer ${studentFreeToken}`)
        .expect(404);

      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('PROJECT_NOT_FOUND');
    });

    it('direct URL access by a premium user succeeds before the time and sets earlyAccess: true', async () => {
      const res = await request(app)
        .get(`/api/projects/${standardProject._id}`)
        .set('Authorization', `Bearer ${studentPremiumToken}`)
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data.earlyAccess).toBe(true);
      expect(res.body.data.visibleToAllAt).toBeTruthy();
    });

    it('the apply guard blocks a non-premium student before visibleToAllAt with 403 NOT_YET_VISIBLE', async () => {
      const res = await request(app)
        .post(`/api/projects/${standardProject._id}/apply`)
        .set('Authorization', `Bearer ${studentFreeToken}`)
        .send({ note: 'I want to work on this' })
        .expect(403);

      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('NOT_YET_VISIBLE');

      const appCount = await Application.countDocuments({ projectId: standardProject._id });
      expect(appCount).toBe(0);
    });

    it('allows a premium student to apply before visibleToAllAt', async () => {
      const res = await request(app)
        .post(`/api/projects/${standardProject._id}/apply`)
        .set('Authorization', `Bearer ${studentPremiumToken}`)
        .send({ note: 'Premium application' })
        .expect(201);

      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('applied');

      const appCount = await Application.countDocuments({ projectId: standardProject._id });
      expect(appCount).toBe(1);
    });

    it('allows a free student to apply after visibleToAllAt passes', async () => {
      // Advance clock past 6 hours
      setClock({ now: () => new Date(baseTime.getTime() + (6 * 3600 + 60) * 1000) });

      const res = await request(app)
        .post(`/api/projects/${standardProject._id}/apply`)
        .set('Authorization', `Bearer ${studentFreeToken}`)
        .send({ note: 'Free student applying after window opens' })
        .expect(201);

      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('applied');
    });
  });
});
