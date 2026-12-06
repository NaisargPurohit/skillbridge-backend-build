import bcrypt from 'bcrypt';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { User } from '../../src/models/User.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Project } from '../../src/models/Project.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { Application } from '../../src/models/Application.js';
import { Submission } from '../../src/models/Submission.js';
import { Feedback } from '../../src/models/Feedback.js';
import { CoinLedger } from '../../src/models/CoinLedger.js';
import { strictPublishSchema } from '../../src/validators/projectValidators.js';
import {
  seedDemo,
  assertSeedDemoPreconditions,
  DEMO_DOMAIN,
  DEMO_REQUESTER_EMAILS,
  DEMO_ORG_NAMES,
  DEMO_TASK_TITLES,
} from '../../scripts/seedDemo.js';
import {
  unseedDemo,
  assertUnseedDemoPreconditions,
} from '../../scripts/unseedDemo.js';

describe('Unit: scripts/seedDemo.js & scripts/unseedDemo.js', () => {
  let mongod;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
    await User.init();
    await Organisation.init();
    await Project.init();
    await CoinLedger.init();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongod) {
      await mongod.stop();
    }
  });

  beforeEach(async () => {
    const collections = mongoose.connection.collections;
    for (const key in collections) {
      await collections[key].deleteMany({});
    }
  });

  test('CLI preconditions refuse to run without --confirm or MONGO_URI', () => {
    expect(() =>
      assertSeedDemoPreconditions({ argv: [], env: { MONGO_URI: 'mongodb://localhost/test' } })
    ).toThrow(/--confirm/);
    expect(() =>
      assertSeedDemoPreconditions({ argv: ['--confirm'], env: {} })
    ).toThrow(/MONGO_URI/);

    expect(() =>
      assertUnseedDemoPreconditions({ argv: [], env: { MONGO_URI: 'mongodb://localhost/test' } })
    ).toThrow(/--confirm/);
    expect(() =>
      assertUnseedDemoPreconditions({ argv: ['--confirm'], env: {} })
    ).toThrow(/MONGO_URI/);
  });

  test('seeds 3 verified orgs, 3 unusable demo requesters, and 14 published tasks without side entities', async () => {
    const nowDate = new Date();
    const summary = await seedDemo({ nowDate });

    expect(summary).toEqual({
      requestersTotal: 3,
      orgsTotal: 3,
      tasksTotal: 14,
      requestersCreated: 3,
      orgsCreated: 3,
      tasksCreated: 14,
    });

    const requesters = await User.find({ email: { $in: DEMO_REQUESTER_EMAILS } }).select('+passwordHash');
    expect(requesters).toHaveLength(3);
    for (const reqUser of requesters) {
      expect(reqUser.role).toBe('requester');
      expect(reqUser.email.endsWith(`@${DEMO_DOMAIN}`)).toBe(true);
      expect(reqUser.name.startsWith('[Demo] ')).toBe(true);
      expect(typeof reqUser.passwordHash).toBe('string');
      expect(reqUser.passwordHash.length).toBeGreaterThan(20);
      expect(await bcrypt.compare('Password123!', reqUser.passwordHash)).toBe(false);
    }

    const orgs = await Organisation.find({ name: { $in: DEMO_ORG_NAMES } });
    expect(orgs).toHaveLength(3);
    expect(orgs.every((o) => o.status === 'verified')).toBe(true);

    const projects = await Project.find({ 'scopeCard.title': { $in: DEMO_TASK_TITLES } });
    expect(projects).toHaveLength(14);

    const paidCount = projects.filter((p) => p.scopeCard.compensation === 'paid').length;
    const volunteerCount = projects.filter((p) => p.scopeCard.compensation === 'volunteer').length;
    const greenCount = projects.filter((p) => p.scopeCard.isGreen === true).length;
    expect(paidCount).toBeGreaterThan(0);
    expect(volunteerCount).toBeGreaterThan(0);
    expect(greenCount).toBeGreaterThan(0);

    const minDue = nowDate.getTime() + 29 * 24 * 60 * 60 * 1000;
    const maxDue = nowDate.getTime() + 61 * 24 * 60 * 60 * 1000;

    for (const p of projects) {
      expect(p.status).toBe('Published');
      expect(p.scopeCard.title.startsWith('[Demo] ')).toBe(true);
      const dueMs = new Date(p.scopeCard.dueDate).getTime();
      expect(dueMs).toBeGreaterThanOrEqual(minDue);
      expect(dueMs).toBeLessThanOrEqual(maxDue);
      expect(p.scopeCard.sdgTags.length).toBeGreaterThanOrEqual(1);
      expect(strictPublishSchema.safeParse(p.scopeCard.toObject()).success).toBe(true);
    }

    // Must not create students, profiles, applications, submissions, feedback, or ledger entries
    expect(await User.countDocuments({ role: 'student' })).toBe(0);
    expect(await StudentProfile.countDocuments()).toBe(0);
    expect(await Application.countDocuments()).toBe(0);
    expect(await Submission.countDocuments()).toBe(0);
    expect(await Feedback.countDocuments()).toBe(0);
    expect(await CoinLedger.countDocuments()).toBe(0);
  });

  test('is idempotent: running seedDemo twice creates no duplicates', async () => {
    const first = await seedDemo();
    const second = await seedDemo();

    expect(first.requestersCreated).toBe(3);
    expect(first.orgsCreated).toBe(3);
    expect(first.tasksCreated).toBe(14);

    expect(second.requestersCreated).toBe(0);
    expect(second.orgsCreated).toBe(0);
    expect(second.tasksCreated).toBe(0);

    expect(await User.countDocuments()).toBe(3);
    expect(await Organisation.countDocuments()).toBe(3);
    expect(await Project.countDocuments()).toBe(14);
  });

  test('leaves existing real users, wallets, orgs, and tasks untouched, and unseed removes only demo data', async () => {
    // Create real user, wallet entry, org, and task first
    const realUser = await User.create({
      name: 'Real Campus Owner',
      email: 'real.owner@campus.edu',
      passwordHash: await bcrypt.hash('RealPass123!', 10),
      role: 'requester',
      college: 'Real College',
      coinBalance: 250,
    });
    const realLedger = await CoinLedger.create({
      userId: realUser._id,
      type: 'earn',
      delta: 100,
      reason: 'signup_bonus',
      refId: realUser._id.toString(),
      balanceAfter: 100,
    });
    const realOrg = await Organisation.create({
      ownerId: realUser._id,
      name: 'Real Campus Department',
      type: 'department',
      description: 'Real org description',
      contactEmail: 'real.owner@campus.edu',
      status: 'verified',
    });
    const realProject = await Project.create({
      orgId: realOrg._id,
      createdBy: realUser._id,
      status: 'Published',
      publishedAt: new Date(),
      scopeCard: {
        title: 'Real Campus Task',
        summary: 'Real task summary',
        deliverable: 'Real deliverable',
        acceptanceCriteria: ['Criterion A', 'Criterion B'],
        skills: [{ name: 'python', level: 3, weight: 1 }],
        effortHours: 8,
        dueDate: new Date(Date.now() + 20 * 24 * 60 * 60 * 1000),
        compensation: 'volunteer',
      },
    });

    // Seed twice
    await seedDemo();
    await seedDemo();

    expect(await User.countDocuments()).toBe(4);
    expect(await Organisation.countDocuments()).toBe(4);
    expect(await Project.countDocuments()).toBe(15);

    // Assert real data is unchanged
    const reloadedUser = await User.findById(realUser._id);
    expect(reloadedUser.name).toBe('Real Campus Owner');
    expect(reloadedUser.coinBalance).toBe(250);
    const reloadedLedger = await CoinLedger.findById(realLedger._id);
    expect(reloadedLedger.delta).toBe(100);
    const reloadedOrg = await Organisation.findById(realOrg._id);
    expect(reloadedOrg.name).toBe('Real Campus Department');
    const reloadedProject = await Project.findById(realProject._id);
    expect(reloadedProject.scopeCard.title).toBe('Real Campus Task');

    // Unseed removes only demo data
    const unseedRes = await unseedDemo();
    expect(unseedRes).toEqual({
      projectsDeleted: 14,
      orgsDeleted: 3,
      requestersDeleted: 3,
    });

    // Second unseed is safe and deletes 0
    const unseedAgain = await unseedDemo();
    expect(unseedAgain).toEqual({
      projectsDeleted: 0,
      orgsDeleted: 0,
      requestersDeleted: 0,
    });

    // Real data still exists intact
    expect(await User.countDocuments()).toBe(1);
    expect(await Organisation.countDocuments()).toBe(1);
    expect(await Project.countDocuments()).toBe(1);
    expect(await CoinLedger.countDocuments()).toBe(1);
    expect((await Project.findById(realProject._id)).scopeCard.title).toBe('Real Campus Task');
  });
});
