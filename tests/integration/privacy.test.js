import request from 'supertest';
import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Project } from '../../src/models/Project.js';
import { Application } from '../../src/models/Application.js';
import { Submission } from '../../src/models/Submission.js';
import { Feedback } from '../../src/models/Feedback.js';
import { CoinLedger } from '../../src/models/CoinLedger.js';
import { Notification } from '../../src/models/Notification.js';
import { SavedSearch } from '../../src/models/SavedSearch.js';
import { ProfileView } from '../../src/models/ProfileView.js';
import { ChatSession } from '../../src/models/ChatSession.js';
import { AuditLog } from '../../src/models/AuditLog.js';
import { signToken } from '../../src/services/authService.js';
import { registerListeners } from '../../src/services/listeners/index.js';

describe('Integration: Privacy, Data Retention, Export & Deletion (Prompt 39)', () => {
  let mongoServer;
  let app;

  let studentA;
  let tokenA;
  let studentB;
  let requester;
  let requesterToken;
  let org;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());

    await User.init();
    await StudentProfile.init();
    await Organisation.init();
    await Project.init();
    await Application.init();
    await Submission.init();
    await Feedback.init();
    await CoinLedger.init();
    await Notification.init();
    await SavedSearch.init();
    await ProfileView.init();
    await ChatSession.init();
    await AuditLog.init();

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
    await Project.deleteMany({});
    await Application.deleteMany({});
    await Submission.deleteMany({});
    await Feedback.deleteMany({});
    await CoinLedger.deleteMany({});
    await Notification.deleteMany({});
    await SavedSearch.deleteMany({});
    await ProfileView.deleteMany({});
    await ChatSession.deleteMany({});
    await AuditLog.deleteMany({});

    const passwordHash = await bcrypt.hash('Password123!', 10);

    studentA = await User.create({
      name: 'Alice Student',
      email: 'alice@campus.edu',
      passwordHash,
      role: 'student',
      coinBalance: 120,
    });
    tokenA = signToken(studentA);

    studentB = await User.create({
      name: 'Bob Student',
      email: 'bob@campus.edu',
      passwordHash,
      role: 'student',
      coinBalance: 80,
    });

    requester = await User.create({
      name: 'Campus Dept Requester',
      email: 'requester@campus.edu',
      passwordHash,
      role: 'requester',
    });
    requesterToken = signToken(requester);

    org = await Organisation.create({
      name: 'Computer Science Dept',
      ownerId: requester._id,
      type: 'department',
      status: 'verified',
      contactEmail: 'cs@campus.edu',
    });
  });

  describe('1. GET /api/privacy/retention (Public)', () => {
    it('returns configured retention numbers in days and plain language policies', async () => {
      const res = await request(app).get('/api/privacy/retention');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const data = res.body.data;
      expect(data.retention).toEqual({
        profileViews: 30,
        chatSessions: 90,
        notifications: 60,
        emailLogs: 90,
        llmUsage: 180,
        auditLog: 365,
      });

      expect(Array.isArray(data.policies)).toBe(true);
      expect(data.policies.length).toBe(6);

      const profileViewPolicy = data.policies.find((p) => p.key === 'profileViews');
      expect(profileViewPolicy).toBeDefined();
      expect(profileViewPolicy.days).toBe(30);
      expect(typeof profileViewPolicy.description).toBe('string');
      expect(profileViewPolicy.description.length).toBeGreaterThan(15);

      const auditPolicy = data.policies.find((p) => p.key === 'auditLog');
      expect(auditPolicy).toBeDefined();
      expect(auditPolicy.days).toBe(365);
    });
  });

  describe('2. GET /api/privacy/export (Authenticated)', () => {
    it('returns 401 when called without authentication', async () => {
      const res = await request(app).get('/api/privacy/export');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it("exports only caller's own data and never leaks other users' records", async () => {
      // Setup Student A's records
      await StudentProfile.create({
        userId: studentA._id,
        bio: 'Alice bio for research and web design',
        skills: [{ name: 'figma', level: 4 }],
        weeklyHours: 10,
      });

      const project1 = await Project.create({
        orgId: org._id,
        createdBy: requester._id,
        status: 'Closed',
        scopeCard: {
          title: 'Design Task',
          description: 'UI Wireframes',
          deliverables: ['Figma link'],
          dueDate: new Date(Date.now() + 86400000),
          category: 'design',
          requiredSkills: ['figma'],
          effortHours: 5,
        },
      });

      const appA = await Application.create({
        projectId: project1._id,
        studentId: studentA._id,
        note: 'Alice proposal',
        status: 'selected',
      });

      const subA = await Submission.create({
        projectId: project1._id,
        studentId: studentA._id,
        revisionNo: 1,
        links: [{ label: 'Figma', url: 'https://figma.com/design1' }],
        note: 'Submitted on time',
        status: 'submitted',
      });

      const fbA = await Feedback.create({
        projectId: project1._id,
        fromUserId: studentA._id,
        toUserId: requester._id,
        fromRole: 'student',
        ratings: { clarity: 5, responsiveness: 4, fairness: 5 },
        overall: 4.7,
        revealAt: new Date(),
        publicReview: 'Great project to work on!',
        status: 'revealed',
      });

      await CoinLedger.create({
        userId: studentA._id,
        type: 'earn',
        delta: 20,
        balanceAfter: 120,
        reason: 'task_accepted',
        refId: project1._id.toString(),
      });

      await Notification.create({
        userId: studentA._id,
        type: 'submission_accepted',
        title: 'Task Accepted',
        message: 'Your work has been accepted!',
      });

      await SavedSearch.create({
        userId: studentA._id,
        name: 'Design tasks',
        filters: { category: 'design' },
      });

      // Setup Student B's records
      await StudentProfile.create({
        userId: studentB._id,
        bio: 'Bob private bio',
        skills: [{ name: 'python', level: 5 }],
      });

      const project2 = await Project.create({
        orgId: org._id,
        createdBy: requester._id,
        status: 'Closed',
        scopeCard: {
          title: 'Bob Task',
          description: 'Python scripts',
          deliverables: ['GitHub link'],
          dueDate: new Date(Date.now() + 86400000),
          category: 'development',
          requiredSkills: ['python'],
          effortHours: 8,
        },
      });

      await Application.create({
        projectId: project2._id,
        studentId: studentB._id,
        note: 'Bob secret proposal',
        status: 'rejected',
      });

      await Submission.create({
        projectId: project2._id,
        studentId: studentB._id,
        revisionNo: 1,
        links: [{ label: 'GitHub', url: 'https://github.com/bob/private' }],
        note: 'Bob submission',
        status: 'submitted',
      });

      await Feedback.create({
        projectId: project2._id,
        fromUserId: studentB._id,
        toUserId: requester._id,
        fromRole: 'student',
        ratings: { clarity: 3, responsiveness: 3, fairness: 3 },
        overall: 3.0,
        revealAt: new Date(),
        publicReview: 'Bob review text',
        status: 'pending',
      });

      await Notification.create({
        userId: studentB._id,
        type: 'application_rejected',
        title: 'Application Rejected',
        message: 'Secret notification for Bob',
      });

      // Alice calls export
      const res = await request(app)
        .get('/api/privacy/export')
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const exportData = res.body.data;
      expect(exportData.user.id).toBe(studentA._id.toString());
      expect(exportData.user.email).toBe('alice@campus.edu');
      expect(exportData.user.passwordHash).toBeUndefined();

      // Profile checks
      expect(exportData.profile.bio).toBe('Alice bio for research and web design');

      // Applications checks: contains Alice's, does NOT contain Bob's
      expect(exportData.applications).toHaveLength(1);
      expect(exportData.applications[0]._id.toString()).toBe(appA._id.toString());
      expect(exportData.applications[0].note).toBe('Alice proposal');

      // Submissions checks
      expect(exportData.submissions).toHaveLength(1);
      expect(exportData.submissions[0]._id.toString()).toBe(subA._id.toString());

      // Feedback written by Alice
      expect(exportData.feedback).toHaveLength(1);
      expect(exportData.feedback[0]._id.toString()).toBe(fbA._id.toString());
      expect(exportData.feedback[0].fromUserId.toString()).toBe(studentA._id.toString());

      // Ledger checks
      expect(exportData.ledger).toHaveLength(1);
      expect(exportData.ledger[0].delta).toBe(20);

      // Notifications checks
      expect(exportData.notifications).toHaveLength(1);
      expect(exportData.notifications[0].title).toBe('Task Accepted');

      // Saved searches
      expect(exportData.savedSearches).toHaveLength(1);

      // Strict negative assertions: Bob's data NEVER appears
      const rawJson = JSON.stringify(exportData);
      expect(rawJson).not.toContain('Bob secret proposal');
      expect(rawJson).not.toContain('https://github.com/bob/private');
      expect(rawJson).not.toContain('Secret notification for Bob');
      expect(rawJson).not.toContain('Bob review text');
      expect(rawJson).not.toContain(studentB._id.toString());
    });
  });

  describe('3. POST /api/privacy/delete-account', () => {
    it('returns 401 when unauthenticated', async () => {
      const res = await request(app)
        .post('/api/privacy/delete-account')
        .send({ password: 'Password123!', confirm: 'DELETE' });

      expect(res.status).toBe(401);
    });

    it('returns 400 when confirm is not exact string DELETE', async () => {
      const res = await request(app)
        .post('/api/privacy/delete-account')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ password: 'Password123!', confirm: 'delete' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('returns 401 INVALID_CREDENTIALS when password is incorrect', async () => {
      const res = await request(app)
        .post('/api/privacy/delete-account')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ password: 'WrongPassword!', confirm: 'DELETE' });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    });

    it('blocks deletion with 409 ACTIVE_WORK if student has an Assigned task', async () => {
      await Project.create({
        orgId: org._id,
        createdBy: requester._id,
        status: 'Assigned',
        assignedTo: studentA._id,
        scopeCard: {
          title: 'Active Task',
          description: 'Desc',
          deliverables: ['Link'],
          dueDate: new Date(Date.now() + 86400000),
          category: 'design',
          requiredSkills: ['figma'],
          effortHours: 5,
        },
      });

      const res = await request(app)
        .post('/api/privacy/delete-account')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ password: 'Password123!', confirm: 'DELETE' });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ACTIVE_WORK');
    });

    it('blocks deletion with 409 ACTIVE_WORK if student has a Submitted task', async () => {
      await Project.create({
        orgId: org._id,
        createdBy: requester._id,
        status: 'Submitted',
        assignedTo: studentA._id,
        scopeCard: {
          title: 'Submitted Task',
          description: 'Desc',
          deliverables: ['Link'],
          dueDate: new Date(Date.now() + 86400000),
          category: 'design',
          requiredSkills: ['figma'],
          effortHours: 5,
        },
      });

      const res = await request(app)
        .post('/api/privacy/delete-account')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ password: 'Password123!', confirm: 'DELETE' });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ACTIVE_WORK');
    });

    it('blocks deletion with 409 ACTIVE_WORK if student has a Revision task', async () => {
      await Project.create({
        orgId: org._id,
        createdBy: requester._id,
        status: 'Revision',
        assignedTo: studentA._id,
        scopeCard: {
          title: 'Revision Task',
          description: 'Desc',
          deliverables: ['Link'],
          dueDate: new Date(Date.now() + 86400000),
          category: 'design',
          requiredSkills: ['figma'],
          effortHours: 5,
        },
      });

      const res = await request(app)
        .post('/api/privacy/delete-account')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ password: 'Password123!', confirm: 'DELETE' });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ACTIVE_WORK');
    });

    it('blocks deletion with 409 ACTIVE_WORK if requester has an organisation task in active state', async () => {
      await Project.create({
        orgId: org._id,
        createdBy: requester._id,
        status: 'Assigned',
        assignedTo: studentB._id,
        scopeCard: {
          title: 'Org Assigned Task',
          description: 'Desc',
          deliverables: ['Link'],
          dueDate: new Date(Date.now() + 86400000),
          category: 'design',
          requiredSkills: ['figma'],
          effortHours: 5,
        },
      });

      const res = await request(app)
        .post('/api/privacy/delete-account')
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ password: 'Password123!', confirm: 'DELETE' });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ACTIVE_WORK');
    });

    it('anonymises user, clears personal collections, preserves ledger & completed projects, and writes audit', async () => {
      // Seed personal collections for studentA
      await StudentProfile.create({
        userId: studentA._id,
        bio: 'Alice personal bio',
        skills: [{ name: 'figma', level: 3 }],
      });

      await ProfileView.create({
        studentId: studentA._id,
        viewerId: requester._id,
        viewerOrgId: org._id,
        viewerOrgName: 'Computer Science Dept',
        day: '2026-11-22',
      });

      await ChatSession.create({
        userId: studentA._id,
        messages: [{ role: 'user', content: 'Hello chatbot' }],
      });

      await Notification.create({
        userId: studentA._id,
        type: 'test',
        title: 'Notice',
        message: 'Hello',
      });

      await SavedSearch.create({
        userId: studentA._id,
        name: 'My Search',
        filters: {},
      });

      // Completed project and ledger entries (these must be kept)
      const completedProject = await Project.create({
        orgId: org._id,
        createdBy: requester._id,
        status: 'Accepted',
        assignedTo: studentA._id,
        scopeCard: {
          title: 'Finished Work',
          description: 'Desc',
          deliverables: ['Link'],
          dueDate: new Date(Date.now() - 86400000),
          category: 'design',
          requiredSkills: ['figma'],
          effortHours: 5,
        },
      });

      await CoinLedger.create({
        userId: studentA._id,
        type: 'earn',
        delta: 20,
        balanceAfter: 120,
        reason: 'task_accepted',
        refId: completedProject._id.toString(),
      });

      const prevTokenVersion = studentA.tokenVersion || 0;

      // Execute account deletion
      const res = await request(app)
        .post('/api/privacy/delete-account')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ password: 'Password123!', confirm: 'DELETE' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      // Verify cookie cleared
      const setCookie = res.headers['set-cookie'];
      expect(setCookie).toBeDefined();
      const cookieStr = Array.isArray(setCookie) ? setCookie.join(';') : setCookie;
      expect(cookieStr).toMatch(/token=;/);

      // Verify user model anonymisation
      const updatedUser = await User.findById(studentA._id).select('+passwordHash');
      expect(updatedUser.name).toBe('Deleted user');
      expect(updatedUser.email).toBe(`deleted-${studentA._id.toString()}@invalid`);
      expect(updatedUser.tokenVersion).toBe(prevTokenVersion + 1);
      expect(updatedUser.suspended).toBe(true);
      expect(updatedUser.hidden).toBe(true);

      // Password must no longer match old password
      const passwordMatch = await bcrypt.compare('Password123!', updatedUser.passwordHash);
      expect(passwordMatch).toBe(false);

      // Verify personal collections were purged
      const profile = await StudentProfile.findOne({ userId: studentA._id });
      expect(profile).toBeNull();

      const views = await ProfileView.find({ studentId: studentA._id });
      expect(views).toHaveLength(0);

      const sessions = await ChatSession.find({ userId: studentA._id });
      expect(sessions).toHaveLength(0);

      const notifications = await Notification.find({ userId: studentA._id });
      expect(notifications).toHaveLength(0);

      const searches = await SavedSearch.find({ userId: studentA._id });
      expect(searches).toHaveLength(0);

      // Verify preserved data: ledger and completed project
      const ledgerEntries = await CoinLedger.find({ userId: studentA._id });
      expect(ledgerEntries).toHaveLength(1);
      expect(ledgerEntries[0].delta).toBe(20);

      const projectInDb = await Project.findById(completedProject._id);
      expect(projectInDb).not.toBeNull();
      expect(projectInDb.status).toBe('Accepted');

      // Verify audit log entry
      const auditEntry = await AuditLog.findOne({
        targetId: studentA._id,
        action: 'USER_ACCOUNT_DELETED',
      });
      expect(auditEntry).not.toBeNull();
      expect(auditEntry.meta).toEqual(expect.objectContaining({ anonymised: true }));

      // Strict rule: AuditLog entries must NOT contain personal names or email
      const rawAudit = JSON.stringify(auditEntry);
      expect(rawAudit).not.toContain('Alice');
      expect(rawAudit).not.toContain('alice@campus.edu');

      // Verify subsequent authenticated call with old token fails
      const checkRes = await request(app)
        .get('/api/me')
        .set('Authorization', `Bearer ${tokenA}`);

      expect([401, 403]).toContain(checkRes.status);
      expect(checkRes.body.success).toBe(false);
    });
  });
});
