import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { seedLarge, clearSampleData } from '../../scripts/seedLarge.mjs';
import { User } from '../../src/models/User.js';
import { Project } from '../../src/models/Project.js';
import { CoinLedger } from '../../src/models/CoinLedger.js';
import { Application } from '../../src/models/Application.js';
import { Submission } from '../../src/models/Submission.js';
import { Feedback } from '../../src/models/Feedback.js';

describe('Unit: Large Seed Generator (scripts/seedLarge.mjs)', () => {
  let mongod;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongod.stop();
  });

  beforeEach(async () => {
    const collections = mongoose.connection.collections;
    for (const key in collections) {
      await collections[key].deleteMany({});
    }
  });

  it('running twice with the same seed produces identical counts', async () => {
    const run1 = await seedLarge({
      students: 20,
      orgs: 5,
      projects: 20,
      seed: 42,
      clear: true
    });
    const counts1 = run1.summary;

    const run2 = await seedLarge({
      students: 20,
      orgs: 5,
      projects: 20,
      seed: 42,
      clear: true
    });
    const counts2 = run2.summary;

    expect(counts1.users).toBe(counts2.users);
    expect(counts1.projects).toBe(counts2.projects);
    expect(counts1.studentProfiles).toBe(counts2.studentProfiles);
    expect(counts1.organisations).toBe(counts2.organisations);
    expect(counts1.coinLedger).toBe(counts2.coinLedger);
  }, 30000);

  it('ledger balances reconcile with User.coinBalance for all users', async () => {
    await seedLarge({
      students: 20,
      orgs: 5,
      projects: 25,
      seed: 99,
      clear: true
    });

    const students = await User.find({ role: 'student' });
    expect(students.length).toBeGreaterThan(0);

    for (const student of students) {
      const ledgerEntries = await CoinLedger.find({ userId: student._id });
      const ledgerSum = ledgerEntries.reduce((sum, entry) => sum + entry.delta, 0);

      expect(student.coinBalance).toBe(ledgerSum);
      expect(student.coinBalance).toBeGreaterThanOrEqual(0);
    }
  }, 30000);

  it('every project state has consistent related documents', async () => {
    await seedLarge({
      students: 25,
      orgs: 6,
      projects: 30,
      seed: 123,
      clear: true
    });

    // Check Assigned projects have assignedTo and selected application
    const assignedProjects = await Project.find({
      status: { $in: ['Assigned', 'Submitted', 'Revision', 'Accepted', 'Closed'] }
    });

    for (const proj of assignedProjects) {
      expect(proj.assignedTo).toBeDefined();
      const app = await Application.findOne({ projectId: proj._id, status: 'selected' });
      expect(app).not.toBeNull();
      expect(app.studentId.toString()).toBe(proj.assignedTo.toString());
    }

    // Check Closed projects have submissions and revealed feedback
    const closedProjects = await Project.find({ status: 'Closed' });
    for (const proj of closedProjects) {
      const sub = await Submission.findOne({ projectId: proj._id, status: 'accepted' });
      expect(sub).not.toBeNull();

      const feedbackReviews = await Feedback.find({ projectId: proj._id });
      expect(feedbackReviews.length).toBe(2);
      expect(feedbackReviews[0].revealedAt).not.toBeNull();
      expect(feedbackReviews[1].revealedAt).not.toBeNull();
    }
  }, 30000);

  it('--clear removes only sample data and preserves non-sample records', async () => {
    // Seed sample data
    await seedLarge({
      students: 10,
      orgs: 3,
      projects: 10,
      seed: 42,
      clear: true
    });

    // Create a real/non-sample user
    const realUser = await User.create({
      name: 'Real User Without Prefix',
      email: 'real.student@actualcampus.edu',
      role: 'student',
      passwordHash: 'dummy'
    });

    // Run clear
    await clearSampleData();

    // Verify sample users deleted
    const sampleUsers = await User.find({ email: /sample\.skillbridge\.test/ });
    expect(sampleUsers.length).toBe(0);

    // Verify non-sample user remains intact
    const remainingReal = await User.findById(realUser._id);
    expect(remainingReal).not.toBeNull();
    expect(remainingReal.name).toBe('Real User Without Prefix');
  }, 30000);
});
