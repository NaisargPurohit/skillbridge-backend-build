import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Project } from '../../src/models/Project.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { Application } from '../../src/models/Application.js';
import { BoostUsage } from '../../src/models/BoostUsage.js';
import { CoinLedger } from '../../src/models/CoinLedger.js';
import { signToken } from '../../src/services/authService.js';
import { clearGuards } from '../../src/services/applyGuards.js';
import { setClock, resetClock } from '../../src/utils/time.js';

describe('Integration: Weekly Application Boost (Prompt 26)', () => {
  let mongoReplSet;
  let app;

  let requesterUser;
  let requesterToken;
  let requesterOrg;

  let studentPremium;
  let studentPremiumToken;

  let studentRegular;
  let studentRegularToken;

  let studentB;
  let studentBToken;

  let publishedProject;

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    const uri = mongoReplSet.getUri();
    await mongoose.connect(uri);

    await User.init();
    await Organisation.init();
    await Project.init();
    await StudentProfile.init();
    await Application.init();
    await BoostUsage.init();
    await CoinLedger.init();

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
    await User.deleteMany({});
    await Organisation.deleteMany({});
    await Project.deleteMany({});
    await StudentProfile.deleteMany({});
    await Application.deleteMany({});
    await BoostUsage.deleteMany({});
    await CoinLedger.deleteMany({});

    // Create requester and verified organisation
    requesterUser = await User.create({
      name: 'Requester One',
      email: 'requester@test.edu',
      passwordHash: 'dummyhash123',
      role: 'requester',
    });
    requesterToken = signToken(requesterUser);

    requesterOrg = await Organisation.create({
      name: 'CS Department',
      ownerId: requesterUser._id,
      type: 'department',
      status: 'verified',
      contactEmail: 'cs@test.edu',
      description: 'Computer Science Department',
    });

    // Create published project
    publishedProject = await Project.create({
      title: 'React Dashboard',
      orgId: requesterOrg._id,
      createdBy: requesterUser._id,
      status: 'Published',
      publishedAt: new Date(),
      scopeCard: {
        title: 'React Dashboard',
        summary: 'Build frontend dashboard',
        deliverable: 'Github repo',
        acceptanceCriteria: ['Must have tests'],
        effortHours: 10,
        compensation: 'volunteer',
        requiredSkills: ['react'],
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });

    // Student 1: Premium pass holder
    studentPremium = await User.create({
      name: 'Alice Premium',
      email: 'alice@test.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
      coinBalance: 0,
      premiumUntil: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // Active pass
    });
    studentPremiumToken = signToken(studentPremium);
    await StudentProfile.create({
      userId: studentPremium._id,
      skills: [{ name: 'react', level: 3 }],
      weeklyHours: 10,
      bio: 'Alice is a passionate developer.',
    });

    // Student 2: Regular user with coins
    studentRegular = await User.create({
      name: 'Bob Regular',
      email: 'bob@test.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
      coinBalance: 50,
      premiumUntil: null,
    });
    studentRegularToken = signToken(studentRegular);
    await StudentProfile.create({
      userId: studentRegular._id,
      skills: [{ name: 'react', level: 2 }],
      weeklyHours: 10,
      bio: 'Bob is a hardworking student.',
    });

    // Student 3: Another student
    studentB = await User.create({
      name: 'Charlie Student',
      email: 'charlie@test.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
      coinBalance: 50,
      premiumUntil: null,
    });
    studentBToken = signToken(studentB);
    await StudentProfile.create({
      userId: studentB._id,
      skills: [{ name: 'react', level: 1 }],
      weeklyHours: 5,
      bio: 'Charlie loves open source.',
    });
  });

  describe('POST /api/applications/:id/boost', () => {
    it('allows a premium pass holder to boost for free', async () => {
      const appDoc = await Application.create({
        projectId: publishedProject._id,
        studentId: studentPremium._id,
        status: 'applied',
        boosted: false,
      });

      const res = await request(app)
        .post(`/api/applications/${appDoc._id}/boost`)
        .set('Authorization', `Bearer ${studentPremiumToken}`)
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data.boosted).toBe(true);

      // Verify DB application was updated
      const updatedApp = await Application.findById(appDoc._id);
      expect(updatedApp.boosted).toBe(true);

      // Verify no coin deduction occurred
      const freshUser = await User.findById(studentPremium._id);
      expect(freshUser.coinBalance).toBe(0);

      const ledgerEntries = await CoinLedger.find({ userId: studentPremium._id });
      expect(ledgerEntries).toHaveLength(0);

      // Verify BoostUsage record was created
      const boostUsage = await BoostUsage.findOne({
        userId: studentPremium._id,
        applicationId: appDoc._id,
      });
      expect(boostUsage).toBeDefined();
    });

    it('charges non-premium users the stand-alone price (10 coins) via ledgerService.spend', async () => {
      const appDoc = await Application.create({
        projectId: publishedProject._id,
        studentId: studentRegular._id,
        status: 'applied',
        boosted: false,
      });

      const res = await request(app)
        .post(`/api/applications/${appDoc._id}/boost`)
        .set('Authorization', `Bearer ${studentRegularToken}`)
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data.boosted).toBe(true);

      // Verify DB application updated
      const updatedApp = await Application.findById(appDoc._id);
      expect(updatedApp.boosted).toBe(true);

      // Verify 10 coins were deducted
      const freshUser = await User.findById(studentRegular._id);
      expect(freshUser.coinBalance).toBe(40);

      // Verify CoinLedger entry
      const ledgerEntry = await CoinLedger.findOne({
        userId: studentRegular._id,
        reason: 'app_boost',
        refId: appDoc._id.toString(),
      });
      expect(ledgerEntry).toBeDefined();
      expect(ledgerEntry.delta).toBe(-10);
      expect(ledgerEntry.balanceAfter).toBe(40);

      // Verify BoostUsage created
      const boostUsage = await BoostUsage.findOne({
        userId: studentRegular._id,
        applicationId: appDoc._id,
      });
      expect(boostUsage).toBeDefined();
    });

    it('returns 409 INSUFFICIENT_COINS if a non-premium user does not have enough coins', async () => {
      // Set balance to 5 coins (requires 10)
      await User.findByIdAndUpdate(studentRegular._id, { coinBalance: 5 });

      const appDoc = await Application.create({
        projectId: publishedProject._id,
        studentId: studentRegular._id,
        status: 'applied',
        boosted: false,
      });

      const res = await request(app)
        .post(`/api/applications/${appDoc._id}/boost`)
        .set('Authorization', `Bearer ${studentRegularToken}`)
        .expect(409);

      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INSUFFICIENT_COINS');

      // Application remains unboosted and balance remains untouched
      const updatedApp = await Application.findById(appDoc._id);
      expect(updatedApp.boosted).toBe(false);

      const freshUser = await User.findById(studentRegular._id);
      expect(freshUser.coinBalance).toBe(5);

      const boostUsage = await BoostUsage.findOne({ applicationId: appDoc._id });
      expect(boostUsage).toBeNull();
    });

    it('enforces weekly limit and allows another boost after advancing clock across week boundary', async () => {
      // Set fixed clock: Wednesday of week 47 (2026-11-18 10:00:00 UTC = 15:30 IST)
      let testTime = new Date('2026-11-18T10:00:00.000Z');
      setClock({ now: () => testTime });

      const app1 = await Application.create({
        projectId: publishedProject._id,
        studentId: studentRegular._id,
        status: 'applied',
        boosted: false,
      });

      // Another published project for a second application
      const project2 = await Project.create({
        title: 'Vue Project',
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        publishedAt: new Date(),
        scopeCard: {
          title: 'Vue Project',
          summary: 'Build vue frontend',
          deliverable: 'Github repo',
          acceptanceCriteria: ['Tests required'],
          effortHours: 5,
          compensation: 'volunteer',
          requiredSkills: ['react'],
          dueDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
        },
      });

      const app2 = await Application.create({
        projectId: project2._id,
        studentId: studentRegular._id,
        status: 'applied',
        boosted: false,
      });

      // First boost in week 47 succeeds
      const res1 = await request(app)
        .post(`/api/applications/${app1._id}/boost`)
        .set('Authorization', `Bearer ${studentRegularToken}`)
        .expect(200);

      expect(res1.body.data.boosted).toBe(true);

      // Second boost in the same week (e.g. next day: 2026-11-19) fails with 409 BOOST_LIMIT
      testTime = new Date('2026-11-19T10:00:00.000Z');
      const res2 = await request(app)
        .post(`/api/applications/${app2._id}/boost`)
        .set('Authorization', `Bearer ${studentRegularToken}`)
        .expect(409);

      expect(res2.body.success).toBe(false);
      expect(res2.body.error.code).toBe('BOOST_LIMIT');

      // Now advance clock across the week boundary into week 48 (Monday: 2026-11-23 10:00:00 UTC)
      testTime = new Date('2026-11-23T10:00:00.000Z');

      const res3 = await request(app)
        .post(`/api/applications/${app2._id}/boost`)
        .set('Authorization', `Bearer ${studentRegularToken}`)
        .expect(200);

      expect(res3.body.success).toBe(true);
      expect(res3.body.data.boosted).toBe(true);

      const updatedApp2 = await Application.findById(app2._id);
      expect(updatedApp2.boosted).toBe(true);
    });

    it('returns 403 FORBIDDEN when wrong user attempts to boost an application', async () => {
      const appDoc = await Application.create({
        projectId: publishedProject._id,
        studentId: studentRegular._id,
        status: 'applied',
        boosted: false,
      });

      // studentB tries to boost studentRegular's application
      const res = await request(app)
        .post(`/api/applications/${appDoc._id}/boost`)
        .set('Authorization', `Bearer ${studentBToken}`)
        .expect(403);

      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('FORBIDDEN');

      const appCheck = await Application.findById(appDoc._id);
      expect(appCheck.boosted).toBe(false);
    });

    it('returns 400 if application is already boosted', async () => {
      const appDoc = await Application.create({
        projectId: publishedProject._id,
        studentId: studentRegular._id,
        status: 'applied',
        boosted: true,
      });

      const res = await request(app)
        .post(`/api/applications/${appDoc._id}/boost`)
        .set('Authorization', `Bearer ${studentRegularToken}`)
        .expect(400);

      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('ALREADY_BOOSTED');
    });

    it('returns 400 if application is not in applied status', async () => {
      const appDoc = await Application.create({
        projectId: publishedProject._id,
        studentId: studentRegular._id,
        status: 'withdrawn',
        boosted: false,
      });

      const res = await request(app)
        .post(`/api/applications/${appDoc._id}/boost`)
        .set('Authorization', `Bearer ${studentRegularToken}`)
        .expect(400);

      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('APPLICATION_NOT_APPLIED');
    });

    it('returns 400 if project is not in Published status', async () => {
      await Project.findByIdAndUpdate(publishedProject._id, { status: 'Draft' });

      const appDoc = await Application.create({
        projectId: publishedProject._id,
        studentId: studentRegular._id,
        status: 'applied',
        boosted: false,
      });

      const res = await request(app)
        .post(`/api/applications/${appDoc._id}/boost`)
        .set('Authorization', `Bearer ${studentRegularToken}`)
        .expect(400);

      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('PROJECT_NOT_PUBLISHED');
    });
  });

  describe('Concurrency: Parallel Boost Race Condition', () => {
    it('enforces weekly limit atomically when a non-premium student concurrently boosts 5 applications', async () => {
      // Create 5 published projects
      const projects = await Promise.all(
        Array.from({ length: 5 }, (_, i) =>
          Project.create({
            title: `Concurrent Project ${i + 1}`,
            orgId: requesterOrg._id,
            createdBy: requesterUser._id,
            status: 'Published',
            publishedAt: new Date(),
            scopeCard: {
              title: `Concurrent Project ${i + 1}`,
              summary: 'Scope summary',
              deliverable: 'Deliverable link',
              acceptanceCriteria: ['Tests pass'],
              effortHours: 8,
              compensation: 'volunteer',
              requiredSkills: ['react'],
              dueDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
            },
          })
        )
      );

      // Create 5 applications in status 'applied' for non-premium student
      const apps = await Promise.all(
        projects.map((proj) =>
          Application.create({
            projectId: proj._id,
            studentId: studentRegular._id,
            status: 'applied',
            boosted: false,
          })
        )
      );

      // Fire 5 POST /api/applications/:id/boost requests with Promise.all
      const responses = await Promise.all(
        apps.map((a) =>
          request(app)
            .post(`/api/applications/${a._id}/boost`)
            .set('Authorization', `Bearer ${studentRegularToken}`)
        )
      );

      // Assert exactly one 200 and four 409 BOOST_LIMIT
      const successes = responses.filter((r) => r.status === 200);
      const conflicts = responses.filter((r) => r.status === 409);

      expect(successes).toHaveLength(1);
      expect(conflicts).toHaveLength(4);
      conflicts.forEach((res) => {
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('BOOST_LIMIT');
      });

      // Exactly one BoostUsage row for the week
      const usageRows = await BoostUsage.find({ userId: studentRegular._id });
      expect(usageRows).toHaveLength(1);

      // Exactly one app_boost ledger debit
      const debits = await CoinLedger.find({
        userId: studentRegular._id,
        reason: 'app_boost',
      });
      expect(debits).toHaveLength(1);
      expect(debits[0].delta).toBe(-10);
      expect(debits[0].type).toBe('spend');

      // Balance dropped once (from initial 50 to 40)
      const freshUser = await User.findById(studentRegular._id);
      expect(freshUser.coinBalance).toBe(40);

      // Exactly one application is marked boosted
      const boostedApps = await Application.find({
        studentId: studentRegular._id,
        boosted: true,
      });
      expect(boostedApps).toHaveLength(1);
    });

    it('enforces weekly limit atomically when a premium student concurrently boosts 5 applications (no debit)', async () => {
      // Create 5 published projects
      const projects = await Promise.all(
        Array.from({ length: 5 }, (_, i) =>
          Project.create({
            title: `Premium Concurrent Project ${i + 1}`,
            orgId: requesterOrg._id,
            createdBy: requesterUser._id,
            status: 'Published',
            publishedAt: new Date(),
            scopeCard: {
              title: `Premium Concurrent Project ${i + 1}`,
              summary: 'Scope summary',
              deliverable: 'Deliverable link',
              acceptanceCriteria: ['Tests pass'],
              effortHours: 8,
              compensation: 'volunteer',
              requiredSkills: ['react'],
              dueDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
            },
          })
        )
      );

      // Create 5 applications in status 'applied' for premium student
      const apps = await Promise.all(
        projects.map((proj) =>
          Application.create({
            projectId: proj._id,
            studentId: studentPremium._id,
            status: 'applied',
            boosted: false,
          })
        )
      );

      // Initial balance of premium student
      const initialPremUser = await User.findById(studentPremium._id);
      const initialBalance = initialPremUser.coinBalance;

      // Fire 5 POST /api/applications/:id/boost requests with Promise.all
      const responses = await Promise.all(
        apps.map((a) =>
          request(app)
            .post(`/api/applications/${a._id}/boost`)
            .set('Authorization', `Bearer ${studentPremiumToken}`)
        )
      );

      // Assert exactly one 200 and four 409 BOOST_LIMIT
      const successes = responses.filter((r) => r.status === 200);
      const conflicts = responses.filter((r) => r.status === 409);

      expect(successes).toHaveLength(1);
      expect(conflicts).toHaveLength(4);
      conflicts.forEach((res) => {
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('BOOST_LIMIT');
      });

      // Exactly one BoostUsage row for the week
      const usageRows = await BoostUsage.find({ userId: studentPremium._id });
      expect(usageRows).toHaveLength(1);

      // Exactly zero app_boost ledger entries (free for premium)
      const debits = await CoinLedger.find({
        userId: studentPremium._id,
        reason: 'app_boost',
      });
      expect(debits).toHaveLength(0);

      // Balance did not change
      const freshPremUser = await User.findById(studentPremium._id);
      expect(freshPremUser.coinBalance).toBe(initialBalance);

      // Exactly one application is marked boosted
      const boostedApps = await Application.find({
        studentId: studentPremium._id,
        boosted: true,
      });
      expect(boostedApps).toHaveLength(1);
    });
  });

  describe('Ordering in applicant list (GET /api/projects/:id/applications)', () => {
    it('returns boosted applications first, then chronological', async () => {
      // Create 3 applications in chronological order
      const app1 = await Application.create({
        projectId: publishedProject._id,
        studentId: studentRegular._id,
        note: 'First regular applicant',
        status: 'applied',
        boosted: false,
        createdAt: new Date('2026-11-20T10:00:00.000Z'),
      });

      const app2 = await Application.create({
        projectId: publishedProject._id,
        studentId: studentPremium._id,
        note: 'Second applicant who gets boosted',
        status: 'applied',
        boosted: true, // Boosted!
        createdAt: new Date('2026-11-20T11:00:00.000Z'),
      });

      const app3 = await Application.create({
        projectId: publishedProject._id,
        studentId: studentB._id,
        note: 'Third regular applicant',
        status: 'applied',
        boosted: false,
        createdAt: new Date('2026-11-20T12:00:00.000Z'),
      });

      const res = await request(app)
        .get(`/api/projects/${publishedProject._id}/applications`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(3);

      // Verify that app2 (boosted) is returned first!
      expect(res.body.data[0].id).toBe(app2._id.toString());
      expect(res.body.data[0].boosted).toBe(true);

      // Then app1, then app3
      expect(res.body.data[1].id).toBe(app1._id.toString());
      expect(res.body.data[1].boosted).toBe(false);

      expect(res.body.data[2].id).toBe(app3._id.toString());
      expect(res.body.data[2].boosted).toBe(false);
    });
  });
});
