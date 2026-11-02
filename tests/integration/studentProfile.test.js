import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { registerListeners } from '../../src/services/listeners/index.js';
import { EVENTS, on } from '../../src/utils/events.js';
import { signToken } from '../../src/services/authService.js';
import { SKILLS } from '../../src/config/skills.js';

describe('Integration: Student Profile & Controlled Skill Vocabulary', () => {
  let mongoReplSet;
  let app;

  let studentUser;
  let studentToken;

  let otherStudent;
  let otherStudentToken;

  let requesterUser;
  let requesterToken;

  let moderatorUser;
  let moderatorToken;

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    const uri = mongoReplSet.getUri();
    await mongoose.connect(uri);

    await User.init();
    await StudentProfile.init();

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

    // Create primary student
    studentUser = await User.create({
      name: 'Alice Student',
      email: 'alice@campus.edu',
      passwordHash: 'dummyhash123456789012',
      role: 'student',
      college: 'School of Engineering',
      hidden: false,
    });
    studentToken = signToken(studentUser);

    // Create student profile for primary student
    await StudentProfile.create({
      userId: studentUser._id,
      bio: '',
      skills: [],
      interests: [],
      sdgInterests: [],
      weeklyHours: 0,
      links: [],
      passportVisible: false,
      profileCompletedAwarded: false,
      ratingAvg: 0,
      ratingCount: 0,
      onTimeRate: 0,
      tasksCompleted: 0,
    });

    // Create secondary student
    otherStudent = await User.create({
      name: 'Bob Peer',
      email: 'bob@campus.edu',
      passwordHash: 'dummyhash123456789012',
      role: 'student',
      college: 'School of Design',
      hidden: false,
    });
    otherStudentToken = signToken(otherStudent);

    // Create requester
    requesterUser = await User.create({
      name: 'Campus Org',
      email: 'org@campus.edu',
      passwordHash: 'dummyhash123456789012',
      role: 'requester',
      college: 'Campus',
    });
    requesterToken = signToken(requesterUser);

    // Create moderator
    moderatorUser = await User.create({
      name: 'Campus Moderator',
      email: 'mod@campus.edu',
      passwordHash: 'dummyhash123456789012',
      role: 'moderator',
    });
    moderatorToken = signToken(moderatorUser);
  });

  describe('1. Controlled Skill Vocabulary (GET /api/skills)', () => {
    it('returns full skill vocabulary of ~60 skills across 8 categories', async () => {
      const res = await request(app).get('/api/skills');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBe(SKILLS.length);
      expect(res.body.data.length).toBeGreaterThanOrEqual(55);
      expect(res.body.data.length).toBeLessThanOrEqual(75);

      const first = res.body.data[0];
      expect(first).toHaveProperty('slug');
      expect(first).toHaveProperty('label');
      expect(first).toHaveProperty('category');
    });

    it('filters skills by search term q (label or slug)', async () => {
      const res = await request(app).get('/api/skills?q=react');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.length).toBeGreaterThan(0);
      expect(res.body.data.some((s) => s.slug === 'react')).toBe(true);
    });

    it('filters skills by category', async () => {
      const res = await request(app).get('/api/skills?category=design');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.length).toBeGreaterThan(0);
      expect(res.body.data.every((s) => s.category === 'design')).toBe(true);
    });

    it('combines q and category filters', async () => {
      const res = await request(app).get('/api/skills?q=figma&category=design');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.length).toBe(1);
      expect(res.body.data[0].slug).toBe('figma');
    });
  });

  describe('2. Auto-Created Profile via user.registered Listener', () => {
    it('automatically creates a StudentProfile when a student registers', async () => {
      const res = await request(app).post('/api/auth/register').send({
        name: 'Auto Student',
        email: 'autostudent@campus.edu',
        password: 'Password123!',
        role: 'student',
        college: 'Science Dept',
      });

      expect(res.status).toBe(201);
      const newUserId = res.body.data.user.id;

      // Allow background listener microtask to complete
      await new Promise((resolve) => setTimeout(resolve, 50));

      const profile = await StudentProfile.findOne({ userId: newUserId });
      expect(profile).not.toBeNull();
      expect(profile.userId.toString()).toBe(newUserId);
      expect(profile.skills).toEqual([]);
      expect(profile.bio).toBe('');
      expect(profile.weeklyHours).toBe(0);
      expect(profile.links).toEqual([]);
      expect(profile.profileCompletedAwarded).toBe(false);
      expect(profile.passportVisible).toBe(false);
    });

    it('does not create a StudentProfile for requester registration', async () => {
      const res = await request(app).post('/api/auth/register').send({
        name: 'Auto Requester',
        email: 'autorequester@campus.edu',
        password: 'Password123!',
        role: 'requester',
      });

      expect(res.status).toBe(201);
      const newUserId = res.body.data.user.id;

      await new Promise((resolve) => setTimeout(resolve, 50));

      const profile = await StudentProfile.findOne({ userId: newUserId });
      expect(profile).toBeNull();
    });
  });

  describe('3. Validation Rules (Levels, Duplicates, URLs, Unknown Skills)', () => {
    it('rejects skills not in the controlled vocabulary', async () => {
      const res = await request(app)
        .put('/api/students/me')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          skills: [{ name: 'non-existent-skill', level: 3 }],
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('rejects invalid skill levels (must be integer 1 to 5)', async () => {
      const belowMin = await request(app)
        .put('/api/students/me')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          skills: [{ name: 'react', level: 0 }],
        });
      expect(belowMin.status).toBe(400);

      const aboveMax = await request(app)
        .put('/api/students/me')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          skills: [{ name: 'react', level: 6 }],
        });
      expect(aboveMax.status).toBe(400);

      const nonInteger = await request(app)
        .put('/api/students/me')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          skills: [{ name: 'react', level: 3.5 }],
        });
      expect(nonInteger.status).toBe(400);
    });

    it('rejects duplicate skills in the skills list', async () => {
      const res = await request(app)
        .put('/api/students/me')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          skills: [
            { name: 'react', level: 3 },
            { name: 'react', level: 4 },
          ],
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('rejects more than 15 skills', async () => {
      const sixteenSkills = SKILLS.slice(0, 16).map((s) => ({ name: s.slug, level: 3 }));
      const res = await request(app)
        .put('/api/students/me')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          skills: sixteenSkills,
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('rejects invalid link URLs (only http and https allowed)', async () => {
      const invalidProtocol = await request(app)
        .put('/api/students/me')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          links: [{ label: 'FTP site', url: 'ftp://ftp.example.com/files' }],
        });
      expect(invalidProtocol.status).toBe(400);
      expect(invalidProtocol.body.error.code).toBe('VALIDATION_ERROR');

      const plainText = await request(app)
        .put('/api/students/me')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          links: [{ label: 'My site', url: 'not-a-valid-url' }],
        });
      expect(plainText.status).toBe(400);
    });

    it('rejects more than 5 links', async () => {
      const sixLinks = [1, 2, 3, 4, 5, 6].map((i) => ({
        label: `Link ${i}`,
        url: `https://example.com/${i}`,
      }));

      const res = await request(app)
        .put('/api/students/me')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ links: sixLinks });

      expect(res.status).toBe(400);
    });

    it('rejects weeklyHours outside 0-40', async () => {
      const negative = await request(app)
        .put('/api/students/me')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ weeklyHours: -1 });
      expect(negative.status).toBe(400);

      const overForty = await request(app)
        .put('/api/students/me')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ weeklyHours: 41 });
      expect(overForty.status).toBe(400);
    });

    it('rejects bio longer than 500 characters', async () => {
      const longBio = 'a'.repeat(501);
      const res = await request(app)
        .put('/api/students/me')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ bio: longBio });
      expect(res.status).toBe(400);
    });

    it('rejects non-students from updating profile with 403 FORBIDDEN', async () => {
      const res = await request(app)
        .put('/api/students/me')
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ bio: 'I am a requester' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('4. Profile Completeness and profile.completed Event', () => {
    it('does not emit profile.completed if completeness criteria are not fully met', async () => {
      let eventFired = false;
      const unsubscribe = on(EVENTS.PROFILE_COMPLETED, () => {
        eventFired = true;
      });

      // Bio < 30 chars
      const res1 = await request(app)
        .put('/api/students/me')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          bio: 'Short bio',
          skills: [
            { name: 'react', level: 3 },
            { name: 'python', level: 4 },
            { name: 'figma', level: 2 },
          ],
          weeklyHours: 10,
          links: [{ label: 'GitHub', url: 'https://github.com/alice' }],
        });

      expect(res1.status).toBe(200);
      expect(res1.body.data.profileCompletedAwarded).toBe(false);
      expect(eventFired).toBe(false);

      unsubscribe();
    });

    it('emits profile.completed exactly once when profile first becomes complete', async () => {
      let eventPayloads = [];
      const unsubscribe = on(EVENTS.PROFILE_COMPLETED, (payload) => {
        eventPayloads.push(payload);
      });

      // Now satisfy: bio >= 30 chars, >= 3 skills, weeklyHours > 0, >= 1 link
      const res = await request(app)
        .put('/api/students/me')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          bio: 'Passionate computer science student specializing in web engineering.',
          skills: [
            { name: 'react', level: 3 },
            { name: 'python', level: 4 },
            { name: 'figma', level: 2 },
          ],
          weeklyHours: 15,
          links: [{ label: 'Portfolio', url: 'https://alice.dev' }],
        });

      expect(res.status).toBe(200);
      expect(res.body.data.profileCompletedAwarded).toBe(true);
      expect(eventPayloads.length).toBe(1);
      expect(eventPayloads[0].studentId).toBe(studentUser._id.toString());

      // Subsequent update should NOT emit event again
      const res2 = await request(app)
        .put('/api/students/me')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          bio: 'Even longer bio text updating profile again to verify event is not emitted twice.',
          weeklyHours: 20,
        });

      expect(res2.status).toBe(200);
      expect(res2.body.data.profileCompletedAwarded).toBe(true);
      expect(eventPayloads.length).toBe(1); // Still exactly 1!

      unsubscribe();
    });
  });

  describe('5. Visibility and Public Profiles (GET /api/students/:id & PATCH /api/students/me/visibility)', () => {
    it('updates hidden on User and passportVisible on StudentProfile', async () => {
      const res = await request(app)
        .patch('/api/students/me/visibility')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          hidden: true,
          passportVisible: true,
        });

      expect(res.status).toBe(200);
      expect(res.body.data.hidden).toBe(true);
      expect(res.body.data.passportVisible).toBe(true);

      const refreshedUser = await User.findById(studentUser._id);
      expect(refreshedUser.hidden).toBe(true);

      const refreshedProfile = await StudentProfile.findOne({ userId: studentUser._id });
      expect(refreshedProfile.passportVisible).toBe(true);
    });

    it('rejects visibility patch with empty body', async () => {
      const res = await request(app)
        .patch('/api/students/me/visibility')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('returns public view without email for public profile', async () => {
      const res = await request(app).get(`/api/students/${studentUser._id}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe('Alice Student');
      expect(res.body.data.email).toBeUndefined();
      if (res.body.data.user) {
        expect(res.body.data.user.email).toBeUndefined();
      }
    });

    it('hidden profile returns 404 for anonymous users and other non-moderators', async () => {
      // Mark student as hidden
      await User.findByIdAndUpdate(studentUser._id, { hidden: true });

      // 1. Anonymous visitor -> 404
      const anonRes = await request(app).get(`/api/students/${studentUser._id}`);
      expect(anonRes.status).toBe(404);
      expect(anonRes.body.error.code).toBe('STUDENT_NOT_FOUND');

      // 2. Another student -> 404
      const otherStudentRes = await request(app)
        .get(`/api/students/${studentUser._id}`)
        .set('Authorization', `Bearer ${otherStudentToken}`);
      expect(otherStudentRes.status).toBe(404);

      // 3. Requester -> 404
      const requesterRes = await request(app)
        .get(`/api/students/${studentUser._id}`)
        .set('Authorization', `Bearer ${requesterToken}`);
      expect(requesterRes.status).toBe(404);
    });

    it('hidden profile CAN be viewed by the owner themselves and by moderators', async () => {
      await User.findByIdAndUpdate(studentUser._id, { hidden: true });

      // 1. Owner view
      const ownerRes = await request(app)
        .get(`/api/students/${studentUser._id}`)
        .set('Authorization', `Bearer ${studentToken}`);
      expect(ownerRes.status).toBe(200);
      expect(ownerRes.body.data.name).toBe('Alice Student');

      // 2. Moderator view
      const modRes = await request(app)
        .get(`/api/students/${studentUser._id}`)
        .set('Authorization', `Bearer ${moderatorToken}`);
      expect(modRes.status).toBe(200);
      expect(modRes.body.data.name).toBe('Alice Student');
    });

    it('profile.viewed is emitted for another viewer and NOT for the owner', async () => {
      let viewedEvents = [];
      const unsubscribe = on(EVENTS.PROFILE_VIEWED, (payload) => {
        viewedEvents.push(payload);
      });

      // 1. Owner views own profile -> no event emitted
      await request(app)
        .get(`/api/students/${studentUser._id}`)
        .set('Authorization', `Bearer ${studentToken}`);

      expect(viewedEvents.length).toBe(0);

      // 2. Another student views profile -> event emitted
      await request(app)
        .get(`/api/students/${studentUser._id}`)
        .set('Authorization', `Bearer ${otherStudentToken}`);

      expect(viewedEvents.length).toBe(1);
      expect(viewedEvents[0]).toEqual({
        studentId: studentUser._id.toString(),
        viewerId: otherStudent._id.toString(),
        viewerRole: 'student',
        source: 'direct',
      });

      // 3. Anonymous visitor views profile -> event emitted
      await request(app).get(`/api/students/${studentUser._id}`);

      expect(viewedEvents.length).toBe(2);
      expect(viewedEvents[1]).toEqual({
        studentId: studentUser._id.toString(),
        viewerId: null,
        viewerRole: 'anonymous',
        source: 'direct',
      });

      unsubscribe();
    });

    it('supports looking up profile by profileId as well as userId', async () => {
      const profile = await StudentProfile.findOne({ userId: studentUser._id });

      const res = await request(app).get(`/api/students/${profile._id}`);
      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(profile._id.toString());
    });
  });

  describe('6. Current Student Profile (GET /api/students/me)', () => {
    it('returns current student profile with email included', async () => {
      const res = await request(app)
        .get('/api/students/me')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.userId).toBe(studentUser._id.toString());
      expect(res.body.data.email).toBe('alice@campus.edu');
    });

    it('blocks unauthenticated requests with 401 UNAUTHORIZED', async () => {
      const res = await request(app).get('/api/students/me');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('blocks non-students with 403 FORBIDDEN', async () => {
      const res = await request(app)
        .get('/api/students/me')
        .set('Authorization', `Bearer ${requesterToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });
  });
});
