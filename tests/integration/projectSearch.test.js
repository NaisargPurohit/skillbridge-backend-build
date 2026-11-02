import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Project } from '../../src/models/Project.js';
import { signToken } from '../../src/services/authService.js';

describe('Integration: Project Search, Filtering and Pagination (GET /api/projects)', () => {
  let mongoServer;
  let app;
  let studentUser;
  let studentToken;
  let requesterUser;
  let verifiedOrg;
  let secondOrg;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await mongoose.connect(uri);
    app = createApp();

    // Ensure text index is created on Project collection
    await Project.init();

    // Create student user
    studentUser = await User.create({
      name: 'Search Tester Student',
      email: 'search.student@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
      college: 'Campus Tech',
      tokenVersion: 0,
      suspended: false,
    });
    studentToken = signToken(studentUser);

    // Create requester user
    requesterUser = await User.create({
      name: 'Search Tester Requester',
      email: 'search.requester@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'requester',
      college: 'Campus Tech',
      tokenVersion: 0,
      suspended: false,
    });

    // Create verified organisation 1
    verifiedOrg = await Organisation.create({
      ownerId: requesterUser._id,
      name: 'Green Energy Research Lab',
      type: 'department',
      contactEmail: 'green@campus.edu',
      status: 'verified',
    });

    // Create verified organisation 2
    const secondRequester = await User.create({
      name: 'Second Requester',
      email: 'second.req@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'requester',
      college: 'Campus Tech',
      tokenVersion: 0,
      suspended: false,
    });

    secondOrg = await Organisation.create({
      ownerId: secondRequester._id,
      name: 'Campus Robotics Club',
      type: 'club',
      contactEmail: 'robotics@campus.edu',
      status: 'verified',
    });

    // Seed 30 published tasks with varied attributes
    const baseDate = new Date('2026-11-02T12:00:00.000Z');
    const projectsToInsert = [];

    const skillCatalog = ['react', 'typescript', 'python', 'figma', 'nodejs', 'sql'];

    for (let i = 1; i <= 30; i++) {
      const isPaid = i % 2 === 0;
      const isGreen = i % 3 === 0;
      const effortHours = (i % 8) * 5 + 5; // 5, 10, 15, 20, 25, 30, 35, 40
      const dueDays = (i % 10) + 3; // 3 to 12 days in the future
      const dueDate = new Date(baseDate.getTime() + dueDays * 24 * 60 * 60 * 1000);
      const publishedAt = new Date(baseDate.getTime() + i * 60 * 1000); // incremental minutes
      const org = i % 2 === 0 ? verifiedOrg : secondOrg;

      const primarySkill = skillCatalog[(i - 1) % skillCatalog.length];
      const secondarySkill = skillCatalog[i % skillCatalog.length];

      let title = `Project ${i}: Development and Analytics`;
      if (i === 1) title = 'React Dashboard Frontend Architecture';
      if (i === 2) title = 'Solar Telemetry Dashboard Telemetry';
      if (i === 3) title = 'Campus Biodiversity Survey and Data';
      if (i === 4) title = 'Automated Robotics Teleoperation Interface';
      if (i === 5) title = 'Figma UX Design System Components';
      if (i === 6) title = 'Python Machine Learning Model Evaluation';

      const sdgTags = isGreen ? [7, 13] : [4, 9];

      projectsToInsert.push({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Published',
        publishedAt,
        visibleToAllAt: publishedAt,
        isUrgent: i % 5 === 0,
        teamSize: 1,
        removed: false,
        scopeCard: {
          title,
          summary: `Summary of project ${i} focusing on ${primarySkill} and modern methods.`,
          deliverable: `Clean repository deliverable for project ${i}.`,
          acceptanceCriteria: ['Passes automated test suite', 'Documentation complete'],
          skills: [
            { name: primarySkill, level: 3, weight: 2 },
            { name: secondarySkill, level: 2, weight: 1 },
          ],
          effortHours,
          dueDate,
          compensation: isPaid ? 'paid' : 'volunteer',
          amountInr: isPaid ? 1000 + i * 100 : null,
          revisionLimit: 2,
          sdgTags,
          isGreen,
          supervisorNote: 'Project supervised by department head.',
        },
      });
    }

    await Project.insertMany(projectsToInsert);

    // Seed 5 Draft projects (must NEVER appear in search)
    const drafts = [1, 2, 3, 4, 5].map((i) => ({
      orgId: verifiedOrg._id,
      createdBy: requesterUser._id,
      status: 'Draft',
      removed: false,
      scopeCard: {
        title: `Draft Project ${i} Private Secret`,
        summary: 'Draft summary not published.',
        acceptanceCriteria: ['c1', 'c2'],
        skills: [{ name: 'react', level: 1, weight: 1 }],
      },
    }));
    await Project.insertMany(drafts);

    // Seed 2 Removed projects (must NEVER appear in search)
    const removedProjects = [1, 2].map((i) => ({
      orgId: verifiedOrg._id,
      createdBy: requesterUser._id,
      status: 'Published',
      removed: true,
      publishedAt: new Date(),
      scopeCard: {
        title: `Removed Project ${i}`,
        summary: 'Removed from platform.',
        acceptanceCriteria: ['c1', 'c2'],
        skills: [{ name: 'python', level: 1, weight: 1 }],
      },
    }));
    await Project.insertMany(removedProjects);

    // Seed 1 Closed project (must NEVER appear in search)
    await Project.create({
      orgId: verifiedOrg._id,
      createdBy: requesterUser._id,
      status: 'Closed',
      removed: false,
      publishedAt: new Date(),
      scopeCard: {
        title: 'Closed Completed Task',
        summary: 'Completed and closed task.',
        acceptanceCriteria: ['c1', 'c2'],
        skills: [{ name: 'react', level: 3, weight: 2 }],
      },
    });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  describe('1. Authentication and Projection Safety', () => {
    test('unauthenticated request is rejected with 401 UNAUTHORIZED', async () => {
      const res = await request(app).get('/api/projects');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    test('returns standard pagination envelope and correct summary projection', async () => {
      const res = await request(app)
        .get('/api/projects')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.total).toBe(30);
      expect(res.body.data.page).toBe(1);
      expect(res.body.data.limit).toBe(20);
      expect(res.body.data.items).toHaveLength(20);

      // Verify summary projection contains exact requested fields
      const item = res.body.data.items[0];
      expect(item).toHaveProperty('id');
      expect(item).toHaveProperty('title');
      expect(item).toHaveProperty('summary');
      expect(item).toHaveProperty('skills');
      expect(item).toHaveProperty('effortHours');
      expect(item).toHaveProperty('dueDate');
      expect(item).toHaveProperty('compensation');
      expect(item).toHaveProperty('amountInr');
      expect(item).toHaveProperty('isGreen');
      expect(item).toHaveProperty('sdgTags');
      expect(item).toHaveProperty('organisation');
      expect(item.organisation).toHaveProperty('name');
      expect(item.organisation).toHaveProperty('verified', true);
      expect(item).toHaveProperty('publishedAt');

      // Strict check: NEVER include applicant or draft/internal data
      expect(item.assignedTo).toBeUndefined();
      expect(item.applicants).toBeUndefined();
      expect(item.createdBy).toBeUndefined();
      expect(item.status).toBeUndefined();
      expect(item.removed).toBeUndefined();
      expect(item.__v).toBeUndefined();
      expect(item.scopeCard).toBeUndefined();
    });

    test('draft and removed tasks never leak into search results', async () => {
      const res = await request(app)
        .get('/api/projects?limit=50')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.total).toBe(30);
      expect(res.body.data.items).toHaveLength(30);

      for (const item of res.body.data.items) {
        expect(item.title).not.toMatch(/Draft/i);
        expect(item.title).not.toMatch(/Removed/i);
        expect(item.title).not.toMatch(/Closed/i);
      }
    });
  });

  describe('2. Filter Checks', () => {
    test('filter by comp=volunteer returns only volunteer projects', async () => {
      const res = await request(app)
        .get('/api/projects?comp=volunteer&limit=50')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items.length).toBeGreaterThan(0);
      for (const item of res.body.data.items) {
        expect(item.compensation).toBe('volunteer');
        expect(item.amountInr).toBeNull();
      }
    });

    test('filter by comp=paid returns only paid projects with positive amountInr', async () => {
      const res = await request(app)
        .get('/api/projects?comp=paid&limit=50')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items.length).toBeGreaterThan(0);
      for (const item of res.body.data.items) {
        expect(item.compensation).toBe('paid');
        expect(item.amountInr).toBeGreaterThan(0);
      }
    });

    test('filter by skill (comma separated, any match)', async () => {
      const res = await request(app)
        .get('/api/projects?skill=react,typescript&limit=50')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items.length).toBeGreaterThan(0);
      for (const item of res.body.data.items) {
        const skillNames = item.skills.map((s) => s.name);
        const hasMatch = skillNames.includes('react') || skillNames.includes('typescript');
        expect(hasMatch).toBe(true);
      }
    });

    test('filter by effortMax and effortMin bounds', async () => {
      const res = await request(app)
        .get('/api/projects?effortMin=10&effortMax=20&limit=50')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items.length).toBeGreaterThan(0);
      for (const item of res.body.data.items) {
        expect(item.effortHours).toBeGreaterThanOrEqual(10);
        expect(item.effortHours).toBeLessThanOrEqual(20);
      }
    });

    test('filter by green=true returns only green initiatives', async () => {
      const res = await request(app)
        .get('/api/projects?green=true&limit=50')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items.length).toBeGreaterThan(0);
      for (const item of res.body.data.items) {
        expect(item.isGreen).toBe(true);
      }
    });

    test('filter by sdg tags (comma separated, any match)', async () => {
      const res = await request(app)
        .get('/api/projects?sdg=7,13&limit=50')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items.length).toBeGreaterThan(0);
      for (const item of res.body.data.items) {
        const hasTag = item.sdgTags.includes(7) || item.sdgTags.includes(13);
        expect(hasTag).toBe(true);
      }
    });

    test('filter by dueBefore returns tasks due on or before specified timestamp', async () => {
      const cutoff = new Date('2026-11-08T00:00:00.000Z');
      const res = await request(app)
        .get(`/api/projects?dueBefore=${cutoff.toISOString()}&limit=50`)
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items.length).toBeGreaterThan(0);
      for (const item of res.body.data.items) {
        expect(new Date(item.dueDate).getTime()).toBeLessThanOrEqual(cutoff.getTime());
      }
    });

    test('combined filters narrow results correctly', async () => {
      const res = await request(app)
        .get('/api/projects?comp=paid&green=true&skill=react&effortMax=35')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      for (const item of res.body.data.items) {
        expect(item.compensation).toBe('paid');
        expect(item.isGreen).toBe(true);
        expect(item.skills.some((s) => s.name === 'react')).toBe(true);
        expect(item.effortHours).toBeLessThanOrEqual(35);
      }
    });
  });

  describe('3. Text Search (q) & Relevance Sorting', () => {
    test('text search by title term returns relevant items', async () => {
      const res = await request(app)
        .get('/api/projects?q=Dashboard')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items.length).toBeGreaterThan(0);
      for (const item of res.body.data.items) {
        const titleOrSummary = `${item.title} ${item.summary}`.toLowerCase();
        expect(titleOrSummary).toContain('dashboard');
      }
    });

    test('text search with sort=relevance sorts by text score', async () => {
      const res = await request(app)
        .get('/api/projects?q=React%20Frontend&sort=relevance')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items.length).toBeGreaterThan(0);
      // First result should have both React and Frontend in title (higher weight)
      expect(res.body.data.items[0].title).toContain('React');
    });

    test('special characters such as ?q=.* and ?q=( do not crash or 500', async () => {
      const res1 = await request(app)
        .get('/api/projects?q=.*')
        .set('Authorization', `Bearer ${studentToken}`);
      expect(res1.status).toBe(200);
      expect(res1.body.data.items).toEqual([]);

      const res2 = await request(app)
        .get('/api/projects?q=(')
        .set('Authorization', `Bearer ${studentToken}`);
      expect(res2.status).toBe(200);
      expect(res2.body.data.items).toEqual([]);
    });
  });

  describe('4. Sorting (newest, due, effort)', () => {
    test('sort=newest (default) sorts by publishedAt descending', async () => {
      const res = await request(app)
        .get('/api/projects?sort=newest&limit=30')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      const items = res.body.data.items;
      for (let i = 0; i < items.length - 1; i++) {
        const cur = new Date(items[i].publishedAt).getTime();
        const next = new Date(items[i + 1].publishedAt).getTime();
        expect(cur).toBeGreaterThanOrEqual(next);
      }
    });

    test('sort=due sorts by dueDate ascending', async () => {
      const res = await request(app)
        .get('/api/projects?sort=due&limit=30')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      const items = res.body.data.items;
      for (let i = 0; i < items.length - 1; i++) {
        const cur = new Date(items[i].dueDate).getTime();
        const next = new Date(items[i + 1].dueDate).getTime();
        expect(cur).toBeLessThanOrEqual(next);
      }
    });

    test('sort=effort sorts by effortHours ascending', async () => {
      const res = await request(app)
        .get('/api/projects?sort=effort&limit=30')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      const items = res.body.data.items;
      for (let i = 0; i < items.length - 1; i++) {
        expect(items[i].effortHours).toBeLessThanOrEqual(items[i + 1].effortHours);
      }
    });
  });

  describe('5. Pagination Bounds & Unknown Params', () => {
    test('paginates correctly with page and limit', async () => {
      const page1Res = await request(app)
        .get('/api/projects?page=1&limit=5&sort=newest')
        .set('Authorization', `Bearer ${studentToken}`);

      const page2Res = await request(app)
        .get('/api/projects?page=2&limit=5&sort=newest')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(page1Res.status).toBe(200);
      expect(page2Res.status).toBe(200);

      expect(page1Res.body.data.items).toHaveLength(5);
      expect(page2Res.body.data.items).toHaveLength(5);
      expect(page1Res.body.data.page).toBe(1);
      expect(page2Res.body.data.page).toBe(2);

      // Verify no overlap between page 1 and page 2
      const page1Ids = page1Res.body.data.items.map((i) => i.id);
      const page2Ids = page2Res.body.data.items.map((i) => i.id);
      for (const id of page2Ids) {
        expect(page1Ids).not.toContain(id);
      }
    });

    test('limit exceeding 50 is capped at 50 without error', async () => {
      const res = await request(app)
        .get('/api/projects?limit=500')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.limit).toBe(50);
      expect(res.body.data.items.length).toBe(30); // 30 total tasks
    });

    test('unknown query parameters are ignored', async () => {
      const res = await request(app)
        .get('/api/projects?unknownParam=xyz&anotherInvalid=123')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    test('invalid enum or effort range returns 400 VALIDATION_ERROR', async () => {
      const badComp = await request(app)
        .get('/api/projects?comp=crypto')
        .set('Authorization', `Bearer ${studentToken}`);
      expect(badComp.status).toBe(400);
      expect(badComp.body.error.code).toBe('VALIDATION_ERROR');

      const badSort = await request(app)
        .get('/api/projects?sort=random')
        .set('Authorization', `Bearer ${studentToken}`);
      expect(badSort.status).toBe(400);
      expect(badSort.body.error.code).toBe('VALIDATION_ERROR');

      const badRange = await request(app)
        .get('/api/projects?effortMin=30&effortMax=10')
        .set('Authorization', `Bearer ${studentToken}`);
      expect(badRange.status).toBe(400);
      expect(badRange.body.error.code).toBe('VALIDATION_ERROR');
    });
  });
});
