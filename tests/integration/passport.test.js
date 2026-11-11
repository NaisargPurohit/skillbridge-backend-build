import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { Project } from '../../src/models/Project.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Feedback } from '../../src/models/Feedback.js';
import { ActivityDay } from '../../src/models/ActivityDay.js';
import { signToken } from '../../src/services/authService.js';
import { registerListeners } from '../../src/services/listeners/index.js';

describe('Integration: Impact Passport & PDF (passportRoutes.js)', () => {
  let mongoReplSet;
  let app;

  let ownerStudent;
  let ownerToken;

  let otherStudent;
  let otherStudentToken;

  let requesterUser;
  let requesterToken;

  let moderatorUser;
  let moderatorToken;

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

    app = createApp();
    registerListeners();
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

    // 1. Owner Student
    ownerStudent = await User.create({
      name: 'Maya Patel',
      email: 'maya@campus.edu',
      passwordHash: 'dummyhash123456789012',
      role: 'student',
      hidden: false,
    });
    ownerToken = signToken(ownerStudent);

    await StudentProfile.create({
      userId: ownerStudent._id,
      bio: 'Junior studying computer science and environmental engineering.',
      skills: [
        { name: 'python', level: 4 },
        { name: 'data-analysis', level: 3 },
      ],
      passportVisible: true,
      ratingAvg: 0,
      ratingCount: 0,
    });

    // 2. Other Student
    otherStudent = await User.create({
      name: 'Sam Lee',
      email: 'sam@campus.edu',
      passwordHash: 'dummyhash123456789012',
      role: 'student',
      hidden: false,
    });
    otherStudentToken = signToken(otherStudent);

    // 3. Requester User & Organisation
    requesterUser = await User.create({
      name: 'Prof. Davis',
      email: 'davis@campus.edu',
      passwordHash: 'dummyhash123456789012',
      role: 'requester',
    });
    requesterToken = signToken(requesterUser);

    org = await Organisation.create({
      name: 'Campus Energy Lab',
      ownerId: requesterUser._id,
      type: 'department',
      description: 'Campus energy research',
      contactEmail: 'energy@campus.edu',
      status: 'verified',
    });

    // 4. Moderator User
    moderatorUser = await User.create({
      name: 'Moderator Alex',
      email: 'alex.mod@campus.edu',
      passwordHash: 'dummyhash123456789012',
      role: 'moderator',
    });
    moderatorToken = signToken(moderatorUser);
  });

  describe('1. GET /api/passport/me', () => {
    it('returns the student passport for the authenticated owner', async () => {
      // Create completed project for student
      await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Accepted',
        assignedTo: ownerStudent._id,
        acceptedAt: new Date(),
        scopeCard: {
          title: 'Campus Solar Energy Audit',
          effortHours: 10,
          isGreen: true,
          sdgTags: [7],
        },
      });

      const res = await request(app)
        .get('/api/passport/me')
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe('Maya Patel');
      expect(res.body.data.bio).toContain('environmental engineering');
      expect(res.body.data.tasks).toHaveLength(1);
      expect(res.body.data.tasks[0].title).toBe('Campus Solar Energy Audit');
      expect(res.body.data.tasks[0].organisationName).toBe('Campus Energy Lab');
      expect(res.body.data.totals).toEqual({
        tasks: 1,
        hours: 10,
        greenTasks: 1,
      });
      expect(res.body.data.badges).toContain('first_task');
      expect(res.body.data.badges).toContain('green_task');
      expect(res.body.data.hoursBasis).toBe('estimated_from_scope_card');
      expect(res.body.data.generatedAt).toBeDefined();

      // Privacy checks: NEVER leak email, phone, or other user IDs
      expect(res.body.data.email).toBeUndefined();
      expect(res.body.data.phone).toBeUndefined();
      expect(res.body.data.tasks[0].createdBy).toBeUndefined();
      expect(res.body.data.tasks[0].assignedTo).toBeUndefined();
    });

    it('rejects unauthenticated requests with 401 UNAUTHORIZED', async () => {
      const res = await request(app).get('/api/passport/me');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('rejects requester role calling /api/passport/me with 403 FORBIDDEN', async () => {
      const res = await request(app)
        .get('/api/passport/me')
        .set('Authorization', `Bearer ${requesterToken}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('2. Access Matrix: GET /api/passport/:userId', () => {
    describe('A. Profile is VISIBLE (hidden: false, passportVisible: true)', () => {
      beforeEach(async () => {
        await User.findByIdAndUpdate(ownerStudent._id, { hidden: false });
        await StudentProfile.findOneAndUpdate({ userId: ownerStudent._id }, { passportVisible: true });
      });

      it('Owner can view (200)', async () => {
        const res = await request(app)
          .get(`/api/passport/${ownerStudent._id}`)
          .set('Authorization', `Bearer ${ownerToken}`);
        expect(res.status).toBe(200);
        expect(res.body.data.name).toBe('Maya Patel');
      });

      it('Other student can view (200)', async () => {
        const res = await request(app)
          .get(`/api/passport/${ownerStudent._id}`)
          .set('Authorization', `Bearer ${otherStudentToken}`);
        expect(res.status).toBe(200);
        expect(res.body.data.name).toBe('Maya Patel');
      });

      it('Requester can view (200)', async () => {
        const res = await request(app)
          .get(`/api/passport/${ownerStudent._id}`)
          .set('Authorization', `Bearer ${requesterToken}`);
        expect(res.status).toBe(200);
        expect(res.body.data.name).toBe('Maya Patel');
      });

      it('Moderator can view (200)', async () => {
        const res = await request(app)
          .get(`/api/passport/${ownerStudent._id}`)
          .set('Authorization', `Bearer ${moderatorToken}`);
        expect(res.status).toBe(200);
        expect(res.body.data.name).toBe('Maya Patel');
      });

      it('Anonymous visitor can view (200)', async () => {
        const res = await request(app).get(`/api/passport/${ownerStudent._id}`);
        expect(res.status).toBe(200);
        expect(res.body.data.name).toBe('Maya Patel');
      });
    });

    describe('B. Profile has passportVisible: FALSE (hidden: false, passportVisible: false)', () => {
      beforeEach(async () => {
        await User.findByIdAndUpdate(ownerStudent._id, { hidden: false });
        await StudentProfile.findOneAndUpdate({ userId: ownerStudent._id }, { passportVisible: false });
      });

      it('Owner can view (200)', async () => {
        const res = await request(app)
          .get(`/api/passport/${ownerStudent._id}`)
          .set('Authorization', `Bearer ${ownerToken}`);
        expect(res.status).toBe(200);
        expect(res.body.data.name).toBe('Maya Patel');
      });

      it('Moderator can view (200)', async () => {
        const res = await request(app)
          .get(`/api/passport/${ownerStudent._id}`)
          .set('Authorization', `Bearer ${moderatorToken}`);
        expect(res.status).toBe(200);
        expect(res.body.data.name).toBe('Maya Patel');
      });

      it('Other student receives 404', async () => {
        const res = await request(app)
          .get(`/api/passport/${ownerStudent._id}`)
          .set('Authorization', `Bearer ${otherStudentToken}`);
        expect(res.status).toBe(404);
        expect(res.body.success).toBe(false);
      });

      it('Requester receives 404', async () => {
        const res = await request(app)
          .get(`/api/passport/${ownerStudent._id}`)
          .set('Authorization', `Bearer ${requesterToken}`);
        expect(res.status).toBe(404);
        expect(res.body.success).toBe(false);
      });

      it('Anonymous receives 404', async () => {
        const res = await request(app).get(`/api/passport/${ownerStudent._id}`);
        expect(res.status).toBe(404);
        expect(res.body.success).toBe(false);
      });
    });

    describe('C. Profile is HIDDEN (hidden: true, passportVisible: true)', () => {
      beforeEach(async () => {
        await User.findByIdAndUpdate(ownerStudent._id, { hidden: true });
        await StudentProfile.findOneAndUpdate({ userId: ownerStudent._id }, { passportVisible: true });
      });

      it('Owner can view (200)', async () => {
        const res = await request(app)
          .get(`/api/passport/${ownerStudent._id}`)
          .set('Authorization', `Bearer ${ownerToken}`);
        expect(res.status).toBe(200);
        expect(res.body.data.name).toBe('Maya Patel');
      });

      it('Moderator can view (200)', async () => {
        const res = await request(app)
          .get(`/api/passport/${ownerStudent._id}`)
          .set('Authorization', `Bearer ${moderatorToken}`);
        expect(res.status).toBe(200);
        expect(res.body.data.name).toBe('Maya Patel');
      });

      it('Other student receives 404 ("Hidden profiles never produce a public passport")', async () => {
        const res = await request(app)
          .get(`/api/passport/${ownerStudent._id}`)
          .set('Authorization', `Bearer ${otherStudentToken}`);
        expect(res.status).toBe(404);
        expect(res.body.success).toBe(false);
      });

      it('Requester receives 404', async () => {
        const res = await request(app)
          .get(`/api/passport/${ownerStudent._id}`)
          .set('Authorization', `Bearer ${requesterToken}`);
        expect(res.status).toBe(404);
        expect(res.body.success).toBe(false);
      });

      it('Anonymous receives 404', async () => {
        const res = await request(app).get(`/api/passport/${ownerStudent._id}`);
        expect(res.status).toBe(404);
        expect(res.body.success).toBe(false);
      });
    });
  });

  describe('3. GET /api/passport/:userId/pdf', () => {
    it('returns application/pdf with non-empty body for visible profile', async () => {
      // Completed project
      await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Accepted',
        assignedTo: ownerStudent._id,
        acceptedAt: new Date(),
        scopeCard: {
          title: 'Campus Solar Energy Audit',
          effortHours: 10,
          isGreen: true,
          sdgTags: [7],
        },
      });

      const res = await request(app).get(`/api/passport/${ownerStudent._id}/pdf`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect(res.headers['content-disposition']).toContain(`passport-${ownerStudent._id}.pdf`);
      expect(res.body).toBeDefined();
      expect(res.body.length).toBeGreaterThan(500);

      const header = res.body.slice(0, 5).toString();
      expect(header).toBe('%PDF-');
    });

    it('enforces the same access rules (returns 404 for hidden profile to public caller)', async () => {
      await User.findByIdAndUpdate(ownerStudent._id, { hidden: true });

      // Anonymous -> 404
      const resAnon = await request(app).get(`/api/passport/${ownerStudent._id}/pdf`);
      expect(resAnon.status).toBe(404);
      expect(resAnon.body.success).toBe(false);

      // Owner -> 200 with PDF
      const resOwner = await request(app)
        .get(`/api/passport/${ownerStudent._id}/pdf`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(resOwner.status).toBe(200);
      expect(resOwner.headers['content-type']).toBe('application/pdf');

      // Moderator -> 200 with PDF
      const resMod = await request(app)
        .get(`/api/passport/${ownerStudent._id}/pdf`)
        .set('Authorization', `Bearer ${moderatorToken}`);
      expect(resMod.status).toBe(200);
      expect(resMod.headers['content-type']).toBe('application/pdf');
    });

    it('GET /api/passport/me/pdf returns application/pdf for authenticated student', async () => {
      const res = await request(app)
        .get('/api/passport/me/pdf')
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect(res.body.length).toBeGreaterThan(500);
      expect(res.body.slice(0, 5).toString()).toBe('%PDF-');
    });
  });

  describe('4. Verified Work, Totals & Feedback Absence', () => {
    it('verifies totals, absent unrevealed feedback, and present revealed feedback', async () => {
      // 1. Accepted task with unrevealed feedback
      const p1 = await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Accepted',
        assignedTo: ownerStudent._id,
        acceptedAt: new Date(),
        scopeCard: {
          title: 'Unrevealed Task',
          effortHours: 4,
          isGreen: false,
        },
      });

      await Feedback.create({
        projectId: p1._id,
        fromUserId: requesterUser._id,
        toUserId: ownerStudent._id,
        fromRole: 'requester',
        overall: 3,
        ratings: { quality: 3, communication: 3, timeliness: 3 },
        revealAt: new Date(Date.now() + 86400000),
        revealedAt: null, // UNREVEALED!
      });

      // 2. Closed task with revealed 5-star feedback
      const p2 = await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Closed',
        assignedTo: ownerStudent._id,
        acceptedAt: new Date(),
        scopeCard: {
          title: 'Revealed Five Star Task',
          effortHours: 6,
          isGreen: true,
          sdgTags: [13],
        },
      });

      await Feedback.create({
        projectId: p2._id,
        fromUserId: requesterUser._id,
        toUserId: ownerStudent._id,
        fromRole: 'requester',
        overall: 5,
        ratings: { quality: 5, communication: 5, timeliness: 5 },
        revealAt: new Date(Date.now() - 86400000),
        revealedAt: new Date(Date.now() - 86400000), // REVEALED!
      });

      const res = await request(app).get(`/api/passport/${ownerStudent._id}`);
      expect(res.status).toBe(200);

      const { tasks, totals, averageRating, badges } = res.body.data;

      // Totals check
      expect(totals).toEqual({
        tasks: 2,
        hours: 10, // 4 + 6
        greenTasks: 1,
      });

      // Task 1 (unrevealed feedback absent)
      const t1 = tasks.find((t) => t.title === 'Unrevealed Task');
      expect(t1.ratingReceived).toBeUndefined();

      // Task 2 (revealed feedback present)
      const t2 = tasks.find((t) => t.title === 'Revealed Five Star Task');
      expect(t2.ratingReceived).toBe(5);

      // Average rating: based strictly on revealed ratings
      expect(averageRating).toBe(5.0);

      // Badges: first_task, green_task, five_star
      expect(badges).toContain('first_task');
      expect(badges).toContain('green_task');
      expect(badges).toContain('five_star');
      expect(badges).not.toContain('five_tasks');
    });
  });
});
