import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { Organisation } from '../../src/models/Organisation.js';
import { ProfileView } from '../../src/models/ProfileView.js';
import { signToken } from '../../src/services/authService.js';
import { registerListeners } from '../../src/services/listeners/index.js';

describe('Integration: Profile Views & Insights (Prompt 24)', () => {
  let mongoServer;
  let app;

  let studentUser;
  let studentToken;

  let premiumStudentUser;
  let premiumStudentToken;

  let hiddenStudentUser;

  let verifiedRequester;
  let verifiedRequesterToken;
  let verifiedOrg;

  let unverifiedRequester;
  let unverifiedRequesterToken;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());

    await User.init();
    await StudentProfile.init();
    await Organisation.init();
    await ProfileView.init();

    registerListeners();
    app = createApp();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await User.deleteMany({});
    await StudentProfile.deleteMany({});
    await Organisation.deleteMany({});
    await ProfileView.deleteMany({});

    // 1. Free Student
    studentUser = await User.create({
      name: 'Free Student',
      email: 'free.student@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
      hidden: false,
    });
    studentToken = signToken(studentUser);

    await StudentProfile.create({
      userId: studentUser._id,
      bio: 'Junior Developer',
      skills: [{ name: 'figma', level: 2 }],
      weeklyHours: 10,
    });

    // 2. Premium Student
    premiumStudentUser = await User.create({
      name: 'Premium Student',
      email: 'premium.student@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
      hidden: false,
      premiumUntil: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
    });
    premiumStudentToken = signToken(premiumStudentUser);

    await StudentProfile.create({
      userId: premiumStudentUser._id,
      bio: 'Senior Designer',
      skills: [{ name: 'figma', level: 4 }],
      weeklyHours: 15,
    });

    // 3. Hidden Student
    hiddenStudentUser = await User.create({
      name: 'Hidden Student',
      email: 'hidden.student@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
      hidden: true,
    });

    await StudentProfile.create({
      userId: hiddenStudentUser._id,
      bio: 'Private Profile',
      skills: [{ name: 'python', level: 3 }],
      weeklyHours: 5,
    });

    // 4. Verified Requester & Org
    verifiedRequester = await User.create({
      name: 'Verified Requester',
      email: 'verified.req@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'requester',
    });
    verifiedRequesterToken = signToken(verifiedRequester);

    verifiedOrg = await Organisation.create({
      ownerId: verifiedRequester._id,
      name: 'Robotics Research Lab',
      type: 'department',
      contactEmail: 'robotics@campus.edu',
      status: 'verified',
    });

    // 5. Unverified Requester (no org or pending org)
    unverifiedRequester = await User.create({
      name: 'Unverified Requester',
      email: 'unverified.req@campus.edu',
      passwordHash: 'dummyhash123',
      role: 'requester',
    });
    unverifiedRequesterToken = signToken(unverifiedRequester);
  });

  const waitFor = async (predicate, timeoutMs = 2000, stepMs = 50) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (await predicate()) return;
      await new Promise((r) => setTimeout(r, stepMs));
    }
    throw new Error('Condition not met within timeout');
  };

  describe('View Logging Rules and Listeners', () => {
    it('logs view when viewer is a requester with a verified organisation', async () => {
      const res = await request(app)
        .get(`/api/students/${studentUser._id}`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`);

      expect(res.status).toBe(200);

      await waitFor(async () => {
        const count = await ProfileView.countDocuments({ studentId: studentUser._id });
        return count === 1;
      });

      const record = await ProfileView.findOne({ studentId: studentUser._id }).lean();
      expect(record.viewerOrgName).toBe('Robotics Research Lab');
      expect(record.viewerOrgId.toString()).toBe(verifiedOrg._id.toString());
      expect(record.source).toBe('direct');
      expect(record.viewerId.toString()).toBe(verifiedRequester._id.toString());
    });

    it('passes source "application" when requested with source query param', async () => {
      const res = await request(app)
        .get(`/api/students/${studentUser._id}?source=application`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`);

      expect(res.status).toBe(200);

      await waitFor(async () => {
        const count = await ProfileView.countDocuments({ studentId: studentUser._id });
        return count === 1;
      });

      const record = await ProfileView.findOne({ studentId: studentUser._id }).lean();
      expect(record.source).toBe('application');
    });

    it('rejects invalid source query parameter with 400', async () => {
      const res = await request(app)
        .get(`/api/students/${studentUser._id}?source=invalid_source`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`);

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('does NOT log views by unverified requesters', async () => {
      const res = await request(app)
        .get(`/api/students/${studentUser._id}`)
        .set('Authorization', `Bearer ${unverifiedRequesterToken}`);

      expect(res.status).toBe(200);
      await new Promise((r) => setTimeout(r, 200));

      const count = await ProfileView.countDocuments({ studentId: studentUser._id });
      expect(count).toBe(0);
    });

    it('does NOT log views by students or anonymous callers', async () => {
      // Another student viewing
      await request(app)
        .get(`/api/students/${studentUser._id}`)
        .set('Authorization', `Bearer ${premiumStudentToken}`);

      // Anonymous caller viewing
      await request(app).get(`/api/students/${studentUser._id}`);

      await new Promise((r) => setTimeout(r, 200));
      const count = await ProfileView.countDocuments({ studentId: studentUser._id });
      expect(count).toBe(0);
    });

    it('does NOT log views on hidden students', async () => {
      const res = await request(app)
        .get(`/api/students/${hiddenStudentUser._id}`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`);

      // Requesters receive 404 for hidden students
      expect(res.status).toBe(404);

      await new Promise((r) => setTimeout(r, 200));
      const count = await ProfileView.countDocuments({ studentId: hiddenStudentUser._id });
      expect(count).toBe(0);
    });

    it('deduplicates views per organisation per IST day', async () => {
      // First view
      await request(app)
        .get(`/api/students/${studentUser._id}`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`);

      // Second view same day
      await request(app)
        .get(`/api/students/${studentUser._id}`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`);

      // Third view same day with different source
      await request(app)
        .get(`/api/students/${studentUser._id}?source=application`)
        .set('Authorization', `Bearer ${verifiedRequesterToken}`);

      await waitFor(async () => {
        const count = await ProfileView.countDocuments({ studentId: studentUser._id });
        return count >= 1;
      });

      await new Promise((r) => setTimeout(r, 200));
      const count = await ProfileView.countDocuments({
        studentId: studentUser._id,
        viewerOrgId: verifiedOrg._id,
      });

      expect(count).toBe(1);
    });
  });

  describe('Insights Endpoints (Students Only)', () => {
    beforeEach(async () => {
      // Seed 3 views for free student and premium student
      const org2 = await Organisation.create({
        ownerId: new mongoose.Types.ObjectId(),
        name: 'Design Collective',
        type: 'club',
        contactEmail: 'design.club@campus.edu',
        status: 'verified',
      });

      const org3 = await Organisation.create({
        ownerId: new mongoose.Types.ObjectId(),
        name: 'Green Campus Initiative',
        type: 'ngo',
        contactEmail: 'green@campus.edu',
        status: 'verified',
      });

      const now = Date.now();
      await ProfileView.create([
        {
          studentId: studentUser._id,
          viewerId: verifiedRequester._id,
          viewerOrgId: verifiedOrg._id,
          viewerOrgName: 'Robotics Research Lab',
          source: 'direct',
          day: '2026-11-20',
          viewedAt: new Date(now - 1 * 24 * 3600 * 1000), // 1d ago
        },
        {
          studentId: studentUser._id,
          viewerId: org2.ownerId,
          viewerOrgId: org2._id,
          viewerOrgName: 'Design Collective',
          source: 'search',
          day: '2026-11-15',
          viewedAt: new Date(now - 10 * 24 * 3600 * 1000), // 10d ago
        },
        {
          studentId: premiumStudentUser._id,
          viewerId: verifiedRequester._id,
          viewerOrgId: verifiedOrg._id,
          viewerOrgName: 'Robotics Research Lab',
          source: 'direct',
          day: '2026-11-20',
          viewedAt: new Date(now - 2 * 24 * 3600 * 1000),
        },
        {
          studentId: premiumStudentUser._id,
          viewerId: org2.ownerId,
          viewerOrgId: org2._id,
          viewerOrgName: 'Design Collective',
          source: 'application',
          day: '2026-11-19',
          viewedAt: new Date(now - 3 * 24 * 3600 * 1000),
        },
        {
          studentId: premiumStudentUser._id,
          viewerId: org3.ownerId,
          viewerOrgId: org3._id,
          viewerOrgName: 'Green Campus Initiative',
          source: 'search',
          day: '2026-11-18',
          viewedAt: new Date(now - 4 * 24 * 3600 * 1000),
        },
      ]);
    });

    it('GET /api/insights/profile-views/summary returns counts and locked state for free user', async () => {
      const res = await request(app)
        .get('/api/insights/profile-views/summary')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const { count7d, count30d, isLocked } = res.body.data;
      expect(count7d).toBe(1);
      expect(count30d).toBe(2);
      expect(isLocked).toBe(true);
    });

    it('GET /api/insights/profile-views/summary returns unlocked state for premium student', async () => {
      const res = await request(app)
        .get('/api/insights/profile-views/summary')
        .set('Authorization', `Bearer ${premiumStudentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const { count7d, count30d, isLocked } = res.body.data;
      expect(count7d).toBe(3);
      expect(count30d).toBe(3);
      expect(isLocked).toBe(false);
    });

    it('GET /api/insights/profile-views/summary returns 403 for non-student', async () => {
      const res = await request(app)
        .get('/api/insights/profile-views/summary')
        .set('Authorization', `Bearer ${verifiedRequesterToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('GET /api/insights/profile-views blocks free student with 403 PREMIUM_REQUIRED', async () => {
      const res = await request(app)
        .get('/api/insights/profile-views')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('PREMIUM_REQUIRED');
      expect(res.body.error.details.feature).toBe('profile_views');
    });

    it('GET /api/insights/profile-views returns paginated organisation list for premium user without exposing viewer IDs', async () => {
      const res = await request(app)
        .get('/api/insights/profile-views?page=1&limit=2')
        .set('Authorization', `Bearer ${premiumStudentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const { items, page, limit, total } = res.body.data;
      expect(page).toBe(1);
      expect(limit).toBe(2);
      expect(total).toBe(3);
      expect(items).toHaveLength(2);

      // Verify privacy: only organisationName, viewedAt, source are present
      for (const item of items) {
        expect(item).toHaveProperty('organisationName');
        expect(item).toHaveProperty('viewedAt');
        expect(item).toHaveProperty('source');
        expect(item).not.toHaveProperty('viewerId');
        expect(item).not.toHaveProperty('viewerName');
        expect(item).not.toHaveProperty('viewerEmail');
      }
    });
  });

  describe('Public Privacy Disclosures', () => {
    it('GET /api/privacy/disclosures is public and explains organisation-level logging and 30-day retention', async () => {
      const res = await request(app).get('/api/privacy/disclosures');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const data = res.body.data;
      expect(data).toHaveProperty('disclosure');
      expect(data.disclosure).toContain('30 days');
      expect(data.disclosure).toContain('organisation');
      expect(data.retentionDays).toBe(30);
    });
  });
});
