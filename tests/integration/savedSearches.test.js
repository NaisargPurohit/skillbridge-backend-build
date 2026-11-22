import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Project } from '../../src/models/Project.js';
import { SavedSearch } from '../../src/models/SavedSearch.js';
import { Notification } from '../../src/models/Notification.js';
import { signToken } from '../../src/services/authService.js';
import { registerListeners } from '../../src/services/listeners/index.js';
import { matchesFilters, buildMongoFilterFromFilters } from '../../src/services/savedSearchMatcher.js';
import { emit, EVENTS } from '../../src/utils/events.js';
import { setClock, resetClock } from '../../src/utils/time.js';

describe('Integration: Saved Searches and Alerts (Prompt 34)', () => {
  let mongoServer;
  let app;

  let premiumStudentA;
  let tokenA;

  let premiumStudentB;
  let tokenB;

  let freeStudent;
  let freeToken;

  let requester;
  let requesterToken;
  let testOrg;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());

    await User.init();
    await StudentProfile.init();
    await Organisation.init();
    await Project.init();
    await SavedSearch.init();
    await Notification.init();

    registerListeners();
    app = createApp();
  });

  afterAll(async () => {
    resetClock();
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    resetClock();

    await User.deleteMany({});
    await StudentProfile.deleteMany({});
    await Organisation.deleteMany({});
    await Project.deleteMany({});
    await SavedSearch.deleteMany({});
    await Notification.deleteMany({});

    const fixedTime = new Date('2026-05-15T12:00:00.000Z');
    setClock({ now: () => fixedTime });

    // Premium Student A
    premiumStudentA = await User.create({
      name: 'Student A',
      email: 'student.a@test.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
      status: 'active',
      premiumUntil: new Date('2026-06-30T23:59:59.000Z'),
    });
    await StudentProfile.create({
      userId: premiumStudentA._id,
      college: 'IIT Delhi',
      degree: 'B.Tech',
      graduationYear: 2027,
      skills: [{ name: 'node-js', level: 3, weight: 1 }],
    });
    tokenA = signToken(premiumStudentA);

    // Premium Student B
    premiumStudentB = await User.create({
      name: 'Student B',
      email: 'student.b@test.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
      status: 'active',
      premiumUntil: new Date('2026-06-30T23:59:59.000Z'),
    });
    await StudentProfile.create({
      userId: premiumStudentB._id,
      college: 'BITS Pilani',
      degree: 'B.Tech',
      graduationYear: 2027,
      skills: [{ name: 'react', level: 3, weight: 1 }],
    });
    tokenB = signToken(premiumStudentB);

    // Free Student
    freeStudent = await User.create({
      name: 'Free Student',
      email: 'free@test.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
      status: 'active',
      premiumUntil: null,
    });
    freeToken = signToken(freeStudent);

    // Requester and Organisation
    requester = await User.create({
      name: 'Test Requester',
      email: 'requester@test.org',
      passwordHash: 'dummyhash123',
      role: 'requester',
      status: 'active',
    });
    requesterToken = signToken(requester);

    testOrg = await Organisation.create({
      name: 'Eco Development NGO',
      ownerId: requester._id,
      type: 'ngo',
      contactEmail: 'contact@eco.org',
      status: 'verified',
    });
  });

  describe('1. CRUD and the Limit of 5', () => {
    it('blocks free students with 403 PREMIUM_REQUIRED', async () => {
      const res = await request(app)
        .post('/api/saved-searches')
        .set('Authorization', `Bearer ${freeToken}`)
        .send({ name: 'My Search' });
      expect(res.status).toBe(403);
      expect(res.body.error?.code).toBe('PREMIUM_REQUIRED');
    });

    it('blocks non-students with 403 FORBIDDEN', async () => {
      const res = await request(app)
        .post('/api/saved-searches')
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ name: 'My Search' });
      expect(res.status).toBe(403);
    });

    it('creates, lists, patches, and deletes a saved search', async () => {
      // Create
      const createRes = await request(app)
        .post('/api/saved-searches')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          name: 'React Volunteer Work',
          filters: {
            skill: 'react',
            comp: 'volunteer',
            green: true,
          },
          alertsEnabled: true,
        });

      expect(createRes.status).toBe(201);
      const search = createRes.body.data;
      expect(search.name).toBe('React Volunteer Work');
      expect(search.filters.skill).toBe('react');
      expect(search.filters.comp).toBe('volunteer');
      expect(search.alertsEnabled).toBe(true);

      const searchId = search.id;

      // List
      const listRes = await request(app)
        .get('/api/saved-searches')
        .set('Authorization', `Bearer ${tokenA}`);
      expect(listRes.status).toBe(200);
      expect(listRes.body.data).toHaveLength(1);
      expect(listRes.body.data[0].id).toBe(searchId);

      // Patch
      const patchRes = await request(app)
        .patch(`/api/saved-searches/${searchId}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          name: 'Updated Search Name',
          alertsEnabled: false,
        });
      expect(patchRes.status).toBe(200);
      expect(patchRes.body.data.name).toBe('Updated Search Name');
      expect(patchRes.body.data.alertsEnabled).toBe(false);

      // Delete
      const delRes = await request(app)
        .delete(`/api/saved-searches/${searchId}`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(delRes.status).toBe(200);
      expect(delRes.body.data.deleted).toBe(true);

      // Verify empty list
      const afterDel = await request(app)
        .get('/api/saved-searches')
        .set('Authorization', `Bearer ${tokenA}`);
      expect(afterDel.body.data).toHaveLength(0);
    });

    it('enforces maximum limit of 5 saved searches per user', async () => {
      // Create 5 searches for Student A
      for (let i = 1; i <= 5; i++) {
        const res = await request(app)
          .post('/api/saved-searches')
          .set('Authorization', `Bearer ${tokenA}`)
          .send({ name: `Search #${i}`, filters: { effortMax: i * 5 } });
        expect(res.status).toBe(201);
      }

      // 6th attempt should fail with 409 SAVED_SEARCH_LIMIT
      const res6 = await request(app)
        .post('/api/saved-searches')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ name: 'Search #6' });
      expect(res6.status).toBe(409);
      expect(res6.body.error?.code).toBe('SAVED_SEARCH_LIMIT');

      // Other student can still create up to 5
      const resOther = await request(app)
        .post('/api/saved-searches')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({ name: 'Search for Student B' });
      expect(resOther.status).toBe(201);
    });
  });

  describe('2. Cross-User Access Blocked', () => {
    it('blocks student B from modifying or deleting student A saved search', async () => {
      const createRes = await request(app)
        .post('/api/saved-searches')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ name: 'Student A Private Search' });
      const searchId = createRes.body.data.id;

      // Student B attempts to PATCH Student A's search
      const patchRes = await request(app)
        .patch(`/api/saved-searches/${searchId}`)
        .set('Authorization', `Bearer ${tokenB}`)
        .send({ name: 'Hacked Name' });
      expect(patchRes.status).toBe(403);
      expect(patchRes.body.error?.code).toBe('FORBIDDEN');

      // Student B attempts to DELETE Student A's search
      const delRes = await request(app)
        .delete(`/api/saved-searches/${searchId}`)
        .set('Authorization', `Bearer ${tokenB}`);
      expect(delRes.status).toBe(403);
      expect(delRes.body.error?.code).toBe('FORBIDDEN');

      // Student B cannot see Student A's search in GET
      const listRes = await request(app)
        .get('/api/saved-searches')
        .set('Authorization', `Bearer ${tokenB}`);
      expect(listRes.status).toBe(200);
      expect(listRes.body.data).toHaveLength(0);
    });
  });

  describe('3. Parity Test (matchesFilters vs MongoDB Query)', () => {
    it('agrees with real MongoDB queries for 50 varied generated tasks and filters', async () => {
      const skillsPool = ['react', 'node-js', 'python', 'docker', 'typescript', 'figma'];
      const compPool = ['paid', 'volunteer'];

      // Generate 50 project configs
      for (let i = 0; i < 50; i++) {
        const effortHours = (i % 35) + 1;
        const comp = compPool[i % compPool.length];
        const isGreen = i % 2 === 0;
        const sdgTag = (i % 17) + 1;
        const skillName = skillsPool[i % skillsPool.length];
        const dueDate = new Date(`2026-06-${String((i % 25) + 1).padStart(2, '0')}T00:00:00.000Z`);

        const project = await Project.create({
          orgId: testOrg._id,
          createdBy: requester._id,
          status: 'Published',
          scopeCard: {
            title: `Task ${i} with ${skillName}`,
            summary: `Automated testing task summary ${i}`,
            deliverable: `Deliverable ${i}`,
            effortHours,
            compensation: comp,
            amountInr: comp === 'paid' ? 1000 : null,
            isGreen,
            sdgTags: [sdgTag],
            skills: [{ name: skillName, level: 3, weight: 1 }],
            dueDate,
          },
        });

        // Generate different filter variants across the 50 runs
        let filter = {};
        const variant = i % 8;
        if (variant === 0) {
          filter = { skill: skillName };
        } else if (variant === 1) {
          filter = { effortMin: effortHours - 2, effortMax: effortHours + 2 };
        } else if (variant === 2) {
          filter = { comp };
        } else if (variant === 3) {
          filter = { green: isGreen };
        } else if (variant === 4) {
          filter = { sdg: String(sdgTag) };
        } else if (variant === 5) {
          filter = {
            skill: skillName,
            comp,
            green: isGreen,
          };
        } else if (variant === 6) {
          filter = {
            effortMin: 1,
            effortMax: 40,
            dueBefore: '2026-07-01T00:00:00.000Z',
          };
        } else {
          // Negative filter that should NOT match
          filter = { comp: comp === 'paid' ? 'volunteer' : 'paid' };
        }

        // 1. Evaluate pure function
        const pureResult = matchesFilters(project, filter);

        // 2. Evaluate real database query
        const mongoFilter = buildMongoFilterFromFilters(filter);
        const dbMatches = await Project.countDocuments({
          _id: project._id,
          ...mongoFilter,
        });
        const dbResult = dbMatches === 1;

        // Verify exact parity agreement
        expect(pureResult).toBe(dbResult);
      }
    });
  });

  describe('4. Alert Dispatching via project.published', () => {
    it('fires alert once when a matching project is published', async () => {
      // Student A saves search for green volunteer tasks
      await SavedSearch.create({
        userId: premiumStudentA._id,
        name: 'Eco Volunteer Opportunities',
        filters: { comp: 'volunteer', green: true },
        alertsEnabled: true,
      });

      // Create matching project in Published state
      const matchingProject = await Project.create({
        orgId: testOrg._id,
        createdBy: requester._id,
        status: 'Published',
        publishedAt: new Date('2026-05-15T10:00:00.000Z'),
        visibleToAllAt: new Date('2026-05-15T10:00:00.000Z'),
        scopeCard: {
          title: 'Tree Planting Tracker',
          summary: 'Build a GIS tracker',
          compensation: 'volunteer',
          isGreen: true,
          effortHours: 12,
        },
      });

      // Emit project.published
      emit(EVENTS.PROJECT_PUBLISHED, {
        projectId: matchingProject._id.toString(),
        orgId: testOrg._id.toString(),
      });

      // Wait a tick for async listener
      await new Promise((r) => setTimeout(r, 50));

      // Student A should have exactly 1 notification
      const notifs1 = await Notification.find({ userId: premiumStudentA._id });
      expect(notifs1).toHaveLength(1);
      expect(notifs1[0].type).toBe('saved_search.match');
      expect(notifs1[0].title).toContain('Eco Volunteer Opportunities');
      expect(notifs1[0].message).toContain('Tree Planting Tracker');

      // Emit project.published AGAIN for the same project -> should NOT fire again
      emit(EVENTS.PROJECT_PUBLISHED, {
        projectId: matchingProject._id.toString(),
        orgId: testOrg._id.toString(),
      });
      await new Promise((r) => setTimeout(r, 50));

      const notifs2 = await Notification.find({ userId: premiumStudentA._id });
      expect(notifs2).toHaveLength(1); // Still 1, not duplicated!
    });

    it('does NOT fire alerts when alertsEnabled is false', async () => {
      await SavedSearch.create({
        userId: premiumStudentA._id,
        name: 'Muted Search',
        filters: { comp: 'paid' },
        alertsEnabled: false,
      });

      const project = await Project.create({
        orgId: testOrg._id,
        createdBy: requester._id,
        status: 'Published',
        publishedAt: new Date('2026-05-15T10:00:00.000Z'),
        visibleToAllAt: new Date('2026-05-15T10:00:00.000Z'),
        scopeCard: {
          title: 'Paid Design Work',
          compensation: 'paid',
          amountInr: 3000,
          effortHours: 15,
        },
      });

      emit(EVENTS.PROJECT_PUBLISHED, {
        projectId: project._id.toString(),
        orgId: testOrg._id.toString(),
      });
      await new Promise((r) => setTimeout(r, 50));

      const notifs = await Notification.find({ userId: premiumStudentA._id });
      expect(notifs).toHaveLength(0);
    });

    it('does NOT fire alerts after the user premium pass expires', async () => {
      // Set student pass expired yesterday
      premiumStudentA.premiumUntil = new Date('2026-05-14T00:00:00.000Z');
      await premiumStudentA.save();

      await SavedSearch.create({
        userId: premiumStudentA._id,
        name: 'Expired Pass Search',
        filters: { comp: 'paid' },
        alertsEnabled: true,
      });

      const project = await Project.create({
        orgId: testOrg._id,
        createdBy: requester._id,
        status: 'Published',
        publishedAt: new Date('2026-05-15T10:00:00.000Z'),
        visibleToAllAt: new Date('2026-05-15T10:00:00.000Z'),
        scopeCard: {
          title: 'Paid Backend Task',
          compensation: 'paid',
          amountInr: 2500,
          effortHours: 10,
        },
      });

      emit(EVENTS.PROJECT_PUBLISHED, {
        projectId: project._id.toString(),
        orgId: testOrg._id.toString(),
      });
      await new Promise((r) => setTimeout(r, 50));

      const notifs = await Notification.find({ userId: premiumStudentA._id });
      expect(notifs).toHaveLength(0);
    });
  });
});
