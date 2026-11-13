import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { User } from '../../src/models/User.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Project } from '../../src/models/Project.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { seed } from '../../scripts/seed.js';

describe('Unit: scripts/seed.js (Demo Seed Data & Idempotency)', () => {
  let mongoReplSet;

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(mongoReplSet.getUri());

    await User.init();
    await Organisation.init();
    await Project.init();
    await StudentProfile.init();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoReplSet) {
      await mongoReplSet.stop();
    }
  });

  beforeEach(async () => {
    await User.deleteMany({});
    await Organisation.deleteMany({});
    await Project.deleteMany({});
    await StudentProfile.deleteMany({});
  });

  test('seeds 1 moderator, 2 organisations, 6 students, and 12 tasks across different states', async () => {
    const result = await seed();
    expect(result).toBeDefined();

    // 1 Moderator
    const moderators = await User.find({ role: 'moderator' });
    expect(moderators).toHaveLength(1);
    expect(moderators[0].name.startsWith('[SAMPLE]')).toBe(true);

    // 2 Organisations & 2 Requesters
    const requesters = await User.find({ role: 'requester' });
    expect(requesters).toHaveLength(2);
    expect(requesters.every((r) => r.name.startsWith('[SAMPLE]'))).toBe(true);

    const orgs = await Organisation.find({});
    expect(orgs).toHaveLength(2);
    expect(orgs.every((o) => o.name.startsWith('[SAMPLE]'))).toBe(true);
    expect(orgs.every((o) => o.status === 'verified')).toBe(true);

    // 6 Students & 6 Profiles
    const students = await User.find({ role: 'student' });
    expect(students).toHaveLength(6);
    expect(students.every((s) => s.name.startsWith('[SAMPLE]'))).toBe(true);

    const profiles = await StudentProfile.find({});
    expect(profiles).toHaveLength(6);

    // 12 Tasks in different states
    const projects = await Project.find({});
    expect(projects).toHaveLength(12);
    expect(projects.every((p) => p.scopeCard.title.startsWith('[SAMPLE]'))).toBe(true);

    // Verify task states variety
    const statusCounts = {};
    for (const p of projects) {
      statusCounts[p.status] = (statusCounts[p.status] || 0) + 1;
    }

    expect(statusCounts.Draft).toBeGreaterThanOrEqual(1);
    expect(statusCounts.Published).toBeGreaterThanOrEqual(1);
    expect(statusCounts.Assigned).toBeGreaterThanOrEqual(1);
    expect(statusCounts.Submitted).toBeGreaterThanOrEqual(1);
    expect(statusCounts.Revision).toBeGreaterThanOrEqual(1);
    expect(statusCounts.Accepted).toBeGreaterThanOrEqual(1);
    expect(statusCounts.Closed).toBeGreaterThanOrEqual(1);
  });

  test('is idempotent: running seed twice produces identical counts without duplicate errors', async () => {
    await seed();
    await seed();

    const moderators = await User.find({ role: 'moderator' });
    expect(moderators).toHaveLength(1);

    const requesters = await User.find({ role: 'requester' });
    expect(requesters).toHaveLength(2);

    const orgs = await Organisation.find({});
    expect(orgs).toHaveLength(2);

    const students = await User.find({ role: 'student' });
    expect(students).toHaveLength(6);

    const projects = await Project.find({});
    expect(projects).toHaveLength(12);
  });

  test('refuses to run when NODE_ENV is production and throws exact error', async () => {
    const originalEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      await expect(seed()).rejects.toThrow(
        'Refusing to seed demo data in production (NODE_ENV=production)'
      );
    } finally {
      process.env.NODE_ENV = originalEnv;
    }
  });
});
