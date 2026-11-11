import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { User } from '../../src/models/User.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { Project } from '../../src/models/Project.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Feedback } from '../../src/models/Feedback.js';
import { ActivityDay } from '../../src/models/ActivityDay.js';
import { build, getPassport, generatePassportPdf } from '../../src/services/passportService.js';
import { log } from '../../src/services/activityService.js';

describe('Unit: Impact Passport Service (passportService.js)', () => {
  let mongoReplSet;

  let studentUser;
  let studentProfile;
  let requesterUser;
  let moderatorUser;
  let org;

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(mongoReplSet.getUri());

    await User.init();
    await StudentProfile.init();
    await Project.init();
    await Organisation.init();
    await Feedback.init();
    await ActivityDay.init();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoReplSet.stop();
  });

  beforeEach(async () => {
    await User.deleteMany({});
    await StudentProfile.deleteMany({});
    await Project.deleteMany({});
    await Organisation.deleteMany({});
    await Feedback.deleteMany({});
    await ActivityDay.deleteMany({});

    // Create student
    studentUser = await User.create({
      name: 'Rohan Sharma',
      email: 'rohan@campus.edu',
      passwordHash: 'dummyhash123456789012',
      role: 'student',
      hidden: false,
    });

    studentProfile = await StudentProfile.create({
      userId: studentUser._id,
      bio: 'Enthusiastic full stack developer and climate advocate.',
      skills: [
        { name: 'javascript', level: 4 },
        { name: 'react', level: 3 },
      ],
      passportVisible: true,
      ratingAvg: 0,
      ratingCount: 0,
    });

    // Create requester
    requesterUser = await User.create({
      name: 'Dr. Jane Org',
      email: 'jane@org.edu',
      passwordHash: 'dummyhash123456789012',
      role: 'requester',
    });

    // Create organisation
    org = await Organisation.create({
      name: 'Campus Sustainability Club',
      ownerId: requesterUser._id,
      type: 'club',
      description: 'Campus green initiatives',
      contactEmail: 'sustainability@campus.edu',
      status: 'verified',
    });

    // Create moderator
    moderatorUser = await User.create({
      name: 'Admin Mod',
      email: 'mod@campus.edu',
      passwordHash: 'dummyhash123456789012',
      role: 'moderator',
    });
  });

  describe('1. build(userId) - Verified Work & Privacy', () => {
    it('throws 404 for invalid userId or non-student', async () => {
      await expect(build('invalid-id')).rejects.toThrow('Student not found');
      await expect(build(requesterUser._id)).rejects.toThrow('Student not found');
    });

    it('collects only Accepted and Closed projects for the student (ignores Draft, Published, Assigned, Submitted, Revision)', async () => {
      const fixedAcceptedAt = new Date('2026-10-15T10:00:00Z');

      // 1 Accepted project
      await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Accepted',
        assignedTo: studentUser._id,
        acceptedAt: fixedAcceptedAt,
        scopeCard: {
          title: 'Solar Panel Dashboard',
          summary: 'Build a dashboard for campus solar cells',
          effortHours: 12,
          isGreen: true,
          sdgTags: [7, 13],
        },
      });

      // 1 Closed project
      await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Closed',
        assignedTo: studentUser._id,
        acceptedAt: fixedAcceptedAt,
        scopeCard: {
          title: 'Campus Waste Audit',
          summary: 'Audit cafeteria compost',
          effortHours: 8,
          isGreen: true,
          sdgTags: [12],
        },
      });

      // 1 Assigned project (in-progress - must be IGNORED)
      await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Assigned',
        assignedTo: studentUser._id,
        scopeCard: {
          title: 'Unfinished Task',
          effortHours: 20,
        },
      });

      // 1 Published project (must be IGNORED)
      await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Published',
        scopeCard: {
          title: 'Open Task',
          effortHours: 15,
        },
      });

      const passport = await build(studentUser._id);

      expect(passport.name).toBe('Rohan Sharma');
      expect(passport.bio).toBe('Enthusiastic full stack developer and climate advocate.');
      expect(passport.skills).toEqual([
        { name: 'javascript', level: 4 },
        { name: 'react', level: 3 },
      ]);
      expect(passport.tasks).toHaveLength(2);
      expect(passport.tasks.map((t) => t.title)).toEqual(
        expect.arrayContaining(['Solar Panel Dashboard', 'Campus Waste Audit'])
      );
      expect(passport.totals).toEqual({
        tasks: 2,
        hours: 20, // 12 + 8
        greenTasks: 2,
      });
      expect(passport.hoursBasis).toBe('estimated_from_scope_card');
      expect(passport.generatedAt).toBeDefined();

      // Privacy checks: NEVER leak email, phone, or other user IDs
      expect(passport.email).toBeUndefined();
      expect(passport.phone).toBeUndefined();
      passport.tasks.forEach((t) => {
        expect(t.createdBy).toBeUndefined();
        expect(t.assignedTo).toBeUndefined();
        expect(t.orgId).toBeUndefined();
        expect(t.organisationName).toBe('Campus Sustainability Club');
      });
    });

    it('unrevealed feedback is strictly absent; revealed feedback is included', async () => {
      // Create project with unrevealed feedback
      const p1 = await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Accepted',
        assignedTo: studentUser._id,
        acceptedAt: new Date('2026-10-10T10:00:00Z'),
        scopeCard: {
          title: 'Project With Blind Feedback',
          effortHours: 10,
          isGreen: false,
        },
      });

      // Blind feedback from requester (not yet revealed)
      await Feedback.create({
        projectId: p1._id,
        fromUserId: requesterUser._id,
        toUserId: studentUser._id,
        fromRole: 'requester',
        overall: 5,
        ratings: { quality: 5, communication: 5, timeliness: 5 },
        revealAt: new Date(Date.now() + 86400000),
        revealedAt: null, // UNREVEALED!
        comment: 'Secret nice words',
      });

      // Create project with revealed feedback
      const p2 = await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Closed',
        assignedTo: studentUser._id,
        acceptedAt: new Date('2026-10-12T10:00:00Z'),
        scopeCard: {
          title: 'Project With Revealed Feedback',
          effortHours: 6,
          isGreen: true,
        },
      });

      // Revealed feedback
      await Feedback.create({
        projectId: p2._id,
        fromUserId: requesterUser._id,
        toUserId: studentUser._id,
        fromRole: 'requester',
        overall: 4,
        ratings: { quality: 4, communication: 4, timeliness: 4 },
        revealAt: new Date(Date.now() - 86400000),
        revealedAt: new Date(Date.now() - 86400000), // REVEALED!
        comment: 'Great work',
      });

      const passport = await build(studentUser._id);

      const task1 = passport.tasks.find((t) => t.title === 'Project With Blind Feedback');
      const task2 = passport.tasks.find((t) => t.title === 'Project With Revealed Feedback');

      // Unrevealed feedback must be absent
      expect(task1).toBeDefined();
      expect(task1.ratingReceived).toBeUndefined();
      expect(JSON.stringify(task1)).not.toContain('Secret nice words');

      // Revealed feedback must be present
      expect(task2).toBeDefined();
      expect(task2.ratingReceived).toBe(4);

      // Average rating computed strictly from revealed ratings
      expect(passport.averageRating).toBe(4.0);
    });
  });

  describe('2. Badge Rules Computation', () => {
    it('computes badges accurately: first_task, five_tasks, green_task, streak_7, streak_30, five_star', async () => {
      // 0 tasks initially
      let passport = await build(studentUser._id);
      expect(passport.badges).toEqual([]);

      // 1 regular task -> first_task
      const p1 = await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Accepted',
        assignedTo: studentUser._id,
        scopeCard: { title: 'T1', effortHours: 2, isGreen: false },
      });
      passport = await build(studentUser._id);
      expect(passport.badges).toContain('first_task');
      expect(passport.badges).not.toContain('five_tasks');
      expect(passport.badges).not.toContain('green_task');

      // Add green task -> green_task
      await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Accepted',
        assignedTo: studentUser._id,
        scopeCard: { title: 'T2 Green', effortHours: 3, isGreen: true },
      });
      passport = await build(studentUser._id);
      expect(passport.badges).toContain('first_task');
      expect(passport.badges).toContain('green_task');

      // Add 3 more tasks (total 5) -> five_tasks
      for (let i = 3; i <= 5; i++) {
        await Project.create({
          orgId: org._id,
          createdBy: requesterUser._id,
          status: 'Accepted',
          assignedTo: studentUser._id,
          scopeCard: { title: `T${i}`, effortHours: 2, isGreen: false },
        });
      }
      passport = await build(studentUser._id);
      expect(passport.badges).toContain('five_tasks');

      // Add revealed 5-star feedback -> five_star badge
      await Feedback.create({
        projectId: p1._id,
        fromUserId: requesterUser._id,
        toUserId: studentUser._id,
        fromRole: 'requester',
        overall: 5,
        ratings: { quality: 5, communication: 5, timeliness: 5 },
        revealAt: new Date(),
        revealedAt: new Date(),
      });
      passport = await build(studentUser._id);
      expect(passport.badges).toContain('five_star');

      // Log 7 consecutive days of activity -> streak_7
      const testClock = new Date('2026-11-08T12:00:00Z');
      for (let d = 0; d < 7; d++) {
        const dayDate = new Date(testClock.getTime() - d * 86400000);
        await log(studentUser._id, 'login', dayDate);
      }
      passport = await build(studentUser._id, testClock);
      expect(passport.badges).toContain('streak_7');
      expect(passport.badges).not.toContain('streak_30');

      // Extend to 30 days -> streak_30
      for (let d = 7; d < 30; d++) {
        const dayDate = new Date(testClock.getTime() - d * 86400000);
        await log(studentUser._id, 'login', dayDate);
      }
      passport = await build(studentUser._id, testClock);
      expect(passport.badges).toContain('streak_30');
    });
  });

  describe('3. getPassport(userId, viewer) Access Rules', () => {
    it('allows public access when profile is visible and passportVisible is true', async () => {
      studentUser.hidden = false;
      await studentUser.save();
      studentProfile.passportVisible = true;
      await studentProfile.save();

      const passport = await getPassport(studentUser._id, null);
      expect(passport.name).toBe('Rohan Sharma');
    });

    it('returns 404 to anonymous and third party when passportVisible is false, but allows owner and moderator', async () => {
      studentProfile.passportVisible = false;
      await studentProfile.save();

      // Anonymous -> 404
      await expect(getPassport(studentUser._id, null)).rejects.toThrow('Impact passport not found or not visible');

      // Other student -> 404
      const otherStudent = { _id: new mongoose.Types.ObjectId(), role: 'student' };
      await expect(getPassport(studentUser._id, otherStudent)).rejects.toThrow('Impact passport not found or not visible');

      // Requester -> 404
      await expect(getPassport(studentUser._id, requesterUser)).rejects.toThrow('Impact passport not found or not visible');

      // Owner -> ALLOWED
      const ownerPassport = await getPassport(studentUser._id, studentUser);
      expect(ownerPassport.name).toBe('Rohan Sharma');

      // Moderator -> ALLOWED
      const modPassport = await getPassport(studentUser._id, moderatorUser);
      expect(modPassport.name).toBe('Rohan Sharma');
    });

    it('hidden profile never produces a public passport, even if passportVisible is true', async () => {
      studentUser.hidden = true;
      await studentUser.save();
      studentProfile.passportVisible = true;
      await studentProfile.save();

      // Anonymous -> 404
      await expect(getPassport(studentUser._id, null)).rejects.toThrow('Impact passport not found or not visible');

      // Other student -> 404
      const otherStudent = { _id: new mongoose.Types.ObjectId(), role: 'student' };
      await expect(getPassport(studentUser._id, otherStudent)).rejects.toThrow('Impact passport not found or not visible');

      // Owner -> ALLOWED
      const ownerPassport = await getPassport(studentUser._id, studentUser);
      expect(ownerPassport.name).toBe('Rohan Sharma');

      // Moderator -> ALLOWED
      const modPassport = await getPassport(studentUser._id, moderatorUser);
      expect(modPassport.name).toBe('Rohan Sharma');
    });
  });

  describe('4. generatePassportPdf(passport)', () => {
    it('produces a non-empty PDF buffer with valid PDF header', async () => {
      const passport = await build(studentUser._id);
      const pdfBuffer = await generatePassportPdf(passport);

      expect(Buffer.isBuffer(pdfBuffer)).toBe(true);
      expect(pdfBuffer.length).toBeGreaterThan(500);

      const header = pdfBuffer.slice(0, 5).toString();
      expect(header).toBe('%PDF-');
    });
  });
});
