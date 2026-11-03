import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Project } from '../../src/models/Project.js';
import { Report } from '../../src/models/Report.js';
import { AuditLog } from '../../src/models/AuditLog.js';
import { Notification } from '../../src/models/Notification.js';
import { Feedback } from '../../src/models/Feedback.js';
import { signToken } from '../../src/services/authService.js';

describe('Integration: Reports, Moderation and Audit Tools', () => {
  let mongoServer;
  let app;

  let studentUser;
  let secondStudentUser;
  let requesterUser;
  let moderatorUser;
  let secondModeratorUser;

  let studentToken;
  let secondStudentToken;
  let requesterToken;
  let moderatorToken;

  let org;
  let testProject;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await mongoose.connect(uri);

    app = createApp();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await Report.deleteMany({});
    await AuditLog.deleteMany({});
    await Notification.deleteMany({});
    await Feedback.deleteMany({});
    await Project.deleteMany({});
    await Organisation.deleteMany({});
    await User.deleteMany({});

    studentUser = await User.create({
      name: 'Alice Student',
      email: 'alice@campus.edu',
      passwordHash: 'dummyHash123456789012',
      role: 'student',
      coinBalance: 100,
    });

    secondStudentUser = await User.create({
      name: 'Bob Student',
      email: 'bob@campus.edu',
      passwordHash: 'dummyHash123456789012',
      role: 'student',
      coinBalance: 100,
    });

    requesterUser = await User.create({
      name: 'Charlie Requester',
      email: 'charlie@campus.edu',
      passwordHash: 'dummyHash123456789012',
      role: 'requester',
    });

    moderatorUser = await User.create({
      name: 'Diana Moderator',
      email: 'diana@campus.edu',
      passwordHash: 'dummyHash123456789012',
      role: 'moderator',
    });

    secondModeratorUser = await User.create({
      name: 'Evan Moderator',
      email: 'evan@campus.edu',
      passwordHash: 'dummyHash123456789012',
      role: 'moderator',
    });

    studentToken = signToken(studentUser);
    secondStudentToken = signToken(secondStudentUser);
    requesterToken = signToken(requesterUser);
    moderatorToken = signToken(moderatorUser);

    org = await Organisation.create({
      ownerId: requesterUser._id,
      name: 'Campus Robotics Club',
      type: 'club',
      description: 'Official university robotics organization.',
      contactEmail: 'robotics@campus.edu',
      status: 'verified',
    });

    testProject = await Project.create({
      orgId: org._id,
      createdBy: requesterUser._id,
      status: 'Published',
      publishedAt: new Date(),
      scopeCard: {
        title: 'Build Autonomous Robot UI',
        summary: 'Build a dashboard for autonomous rover diagnostics.',
        deliverable: 'A clean web dashboard repository.',
        effortHours: 15,
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });
  });

  describe('1. Report Creation & Duplicate Prevention (POST /api/reports)', () => {
    test('unauthenticated request fails with 401 UNAUTHORIZED', async () => {
      const res = await request(app)
        .post('/api/reports')
        .send({
          targetType: 'project',
          targetId: testProject._id.toString(),
          reason: 'spam',
          details: 'Suspicious task',
        });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    test('invalid targetType or reason returns 400 VALIDATION_ERROR', async () => {
      const res = await request(app)
        .post('/api/reports')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          targetType: 'invalid_type',
          targetId: testProject._id.toString(),
          reason: 'spam',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    test('reporting yourself is blocked with 400 CANNOT_REPORT_SELF', async () => {
      const res = await request(app)
        .post('/api/reports')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          targetType: 'user',
          targetId: studentUser._id.toString(),
          reason: 'harassment',
          details: 'Self report attempt',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('CANNOT_REPORT_SELF');
    });

    test('reporting your own project is blocked with 400 CANNOT_REPORT_SELF', async () => {
      const res = await request(app)
        .post('/api/reports')
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          targetType: 'project',
          targetId: testProject._id.toString(),
          reason: 'spam',
          details: 'Reporting my own project',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('CANNOT_REPORT_SELF');
    });

    test('reporting non-existent target returns 404', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      const res = await request(app)
        .post('/api/reports')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          targetType: 'project',
          targetId: fakeId,
          reason: 'spam',
        });

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('PROJECT_NOT_FOUND');
    });

    test('happy path creates open report with 201', async () => {
      const res = await request(app)
        .post('/api/reports')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          targetType: 'project',
          targetId: testProject._id.toString(),
          reason: 'misleading',
          details: 'Scope mentions unrealistic deadlines.',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.id).toBeDefined();
      expect(res.body.data.reporterId).toBe(studentUser._id.toString());
      expect(res.body.data.targetType).toBe('project');
      expect(res.body.data.targetId).toBe(testProject._id.toString());
      expect(res.body.data.reason).toBe('misleading');
      expect(res.body.data.details).toBe('Scope mentions unrealistic deadlines.');
      expect(res.body.data.status).toBe('open');

      const saved = await Report.findById(res.body.data.id);
      expect(saved).not.toBeNull();
      expect(saved.status).toBe('open');
    });

    test('duplicate open report on same target is rejected with 409', async () => {
      // First report
      const res1 = await request(app)
        .post('/api/reports')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          targetType: 'project',
          targetId: testProject._id.toString(),
          reason: 'misleading',
          details: 'First report',
        });
      expect(res1.status).toBe(201);

      // Duplicate report by same user while first is open
      const res2 = await request(app)
        .post('/api/reports')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          targetType: 'project',
          targetId: testProject._id.toString(),
          reason: 'spam',
          details: 'Second report attempt',
        });

      expect(res2.status).toBe(409);
      expect(res2.body.success).toBe(false);

      // Different user can report the same target
      const res3 = await request(app)
        .post('/api/reports')
        .set('Authorization', `Bearer ${secondStudentToken}`)
        .send({
          targetType: 'project',
          targetId: testProject._id.toString(),
          reason: 'spam',
          details: 'Second student reporting',
        });
      expect(res3.status).toBe(201);
    });

    test('user can submit new report after previous report was dismissed', async () => {
      const res1 = await request(app)
        .post('/api/reports')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          targetType: 'project',
          targetId: testProject._id.toString(),
          reason: 'spam',
          details: 'First report',
        });
      expect(res1.status).toBe(201);
      const reportId = res1.body.data.id;

      // Moderator dismisses it
      await request(app)
        .patch(`/api/admin/reports/${reportId}`)
        .set('Authorization', `Bearer ${moderatorToken}`)
        .send({
          action: 'dismiss',
          note: 'No violation found',
        });

      // Same user submits again on same target -> succeeds because status is dismissed
      const res2 = await request(app)
        .post('/api/reports')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          targetType: 'project',
          targetId: testProject._id.toString(),
          reason: 'unsafe',
          details: 'New issue appeared',
        });

      expect(res2.status).toBe(201);
      expect(res2.body.data.status).toBe('open');
    });
  });

  describe('2. Permission Failures on Moderator Routes', () => {
    test('non-moderator cannot list reports (403 FORBIDDEN)', async () => {
      const res = await request(app)
        .get('/api/admin/reports')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    test('non-moderator cannot action a report (403 FORBIDDEN)', async () => {
      const report = await Report.create({
        reporterId: studentUser._id,
        targetType: 'project',
        targetId: testProject._id,
        reason: 'spam',
      });

      const res = await request(app)
        .patch(`/api/admin/reports/${report._id}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          action: 'dismiss',
          note: 'Unauthorized attempt',
        });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    test('non-moderator cannot view audit logs (403 FORBIDDEN)', async () => {
      const res = await request(app)
        .get('/api/admin/audit')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    test('non-moderator cannot view admin stats (403 FORBIDDEN)', async () => {
      const res = await request(app)
        .get('/api/admin/stats')
        .set('Authorization', `Bearer ${requesterToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    test('moderator cannot suspend another moderator (403 CANNOT_SUSPEND_MODERATOR)', async () => {
      const report = await Report.create({
        reporterId: studentUser._id,
        targetType: 'user',
        targetId: secondModeratorUser._id,
        reason: 'harassment',
      });

      const res = await request(app)
        .patch(`/api/admin/reports/${report._id}`)
        .set('Authorization', `Bearer ${moderatorToken}`)
        .send({
          action: 'suspend_user',
          note: 'Trying to suspend fellow moderator',
        });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('CANNOT_SUSPEND_MODERATOR');

      const checkMod = await User.findById(secondModeratorUser._id);
      expect(checkMod.suspended).toBe(false);
    });
  });

  describe('3. Action Side Effects & Outcome Notifications', () => {
    test('action: dismiss sets status=dismissed, creates audit entry and notifies reporter', async () => {
      const report = await Report.create({
        reporterId: studentUser._id,
        targetType: 'project',
        targetId: testProject._id,
        reason: 'spam',
        details: 'Testing dismiss',
      });

      const res = await request(app)
        .patch(`/api/admin/reports/${report._id}`)
        .set('Authorization', `Bearer ${moderatorToken}`)
        .send({
          action: 'dismiss',
          note: 'Report invalid after review.',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('dismissed');
      expect(res.body.data.actionBy).toBe(moderatorUser._id.toString());
      expect(res.body.data.actionNote).toBe('Report invalid after review.');

      // Check DB
      const updatedReport = await Report.findById(report._id);
      expect(updatedReport.status).toBe('dismissed');

      // Check AuditLog
      const audit = await AuditLog.findOne({
        actorId: moderatorUser._id,
        action: 'report.dismiss',
        targetId: report._id,
      });
      expect(audit).not.toBeNull();
      expect(audit.reason).toBe('Report invalid after review.');

      // Check Notification to reporter
      const notif = await Notification.findOne({
        userId: studentUser._id,
        type: 'report.outcome',
      });
      expect(notif).not.toBeNull();
      expect(notif.message).toContain('dismiss');
      expect(notif.message).toContain('Report invalid after review.');
    });

    test('action: remove_content sets Project.removed=true, closes if legal, records audit and notifies reporter', async () => {
      // Create project in Accepted status (where transition to Closed is legal)
      const acceptedProject = await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Accepted',
        scopeCard: {
          title: 'Clean Code Refactoring',
          summary: 'Refactor legacy code.',
          deliverable: 'Clean repo.',
          effortHours: 10,
        },
      });

      const report = await Report.create({
        reporterId: studentUser._id,
        targetType: 'project',
        targetId: acceptedProject._id,
        reason: 'unsafe',
        details: 'Malicious payload in deliverable specification.',
      });

      const res = await request(app)
        .patch(`/api/admin/reports/${report._id}`)
        .set('Authorization', `Bearer ${moderatorToken}`)
        .send({
          action: 'remove_content',
          note: 'Confirmed malicious content in task scope.',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('actioned');

      // Check project: removed should be true AND status should be closed since it was Accepted
      const updatedProject = await Project.findById(acceptedProject._id);
      expect(updatedProject.removed).toBe(true);
      expect(updatedProject.status).toBe('Closed');
      expect(updatedProject.closedAt).not.toBeNull();

      // Check AuditLog
      const audit = await AuditLog.findOne({
        actorId: moderatorUser._id,
        action: 'report.remove_content',
      });
      expect(audit).not.toBeNull();
      expect(audit.reason).toBe('Confirmed malicious content in task scope.');

      // Check notification to reporter
      const notif = await Notification.findOne({
        userId: studentUser._id,
        type: 'report.outcome',
      });
      expect(notif).not.toBeNull();
      expect(notif.message).toContain('remove_content');
    });

    test('action: remove_content on Published project sets removed=true without illegal transition to Closed', async () => {
      const report = await Report.create({
        reporterId: studentUser._id,
        targetType: 'project',
        targetId: testProject._id,
        reason: 'misleading',
      });

      const res = await request(app)
        .patch(`/api/admin/reports/${report._id}`)
        .set('Authorization', `Bearer ${moderatorToken}`)
        .send({
          action: 'remove_content',
          note: 'Task misleading students.',
        });

      expect(res.status).toBe(200);

      // Check project: removed is true, status stays Published (because Published -> Closed is not a direct legal transition)
      const updatedProject = await Project.findById(testProject._id);
      expect(updatedProject.removed).toBe(true);
      expect(updatedProject.status).toBe('Published');
    });

    test('action: warn sends notification to target user and notifies reporter', async () => {
      const report = await Report.create({
        reporterId: studentUser._id,
        targetType: 'user',
        targetId: secondStudentUser._id,
        reason: 'harassment',
        details: 'Rude comments in submission notes.',
      });

      const res = await request(app)
        .patch(`/api/admin/reports/${report._id}`)
        .set('Authorization', `Bearer ${moderatorToken}`)
        .send({
          action: 'warn',
          note: 'First official warning regarding community conduct.',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('actioned');

      // Check warned user received moderator warning notification
      const userWarning = await Notification.findOne({
        userId: secondStudentUser._id,
        type: 'moderator.warning',
      });
      expect(userWarning).not.toBeNull();
      expect(userWarning.message).toContain('First official warning regarding community conduct.');

      // Check reporter received outcome notification
      const reporterNotif = await Notification.findOne({
        userId: studentUser._id,
        type: 'report.outcome',
      });
      expect(reporterNotif).not.toBeNull();
      expect(reporterNotif.message).toContain('warn');

      // Check AuditLog
      const audit = await AuditLog.findOne({
        actorId: moderatorUser._id,
        action: 'report.warn',
      });
      expect(audit).not.toBeNull();
      expect(audit.reason).toBe('First official warning regarding community conduct.');
    });

    test('action: suspend_user sets suspended=true, increments tokenVersion, writes audit and notifies reporter', async () => {
      const report = await Report.create({
        reporterId: studentUser._id,
        targetType: 'user',
        targetId: secondStudentUser._id,
        reason: 'unsafe',
        details: 'Phishing link shared.',
      });

      const initialTokenVersion = secondStudentUser.tokenVersion;

      const res = await request(app)
        .patch(`/api/admin/reports/${report._id}`)
        .set('Authorization', `Bearer ${moderatorToken}`)
        .send({
          action: 'suspend_user',
          note: 'Severe safety violation: phishing links.',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('actioned');

      const suspendedUser = await User.findById(secondStudentUser._id);
      expect(suspendedUser.suspended).toBe(true);
      expect(suspendedUser.tokenVersion).toBe(initialTokenVersion + 1);

      // Audit log entry
      const audit = await AuditLog.findOne({
        actorId: moderatorUser._id,
        action: 'report.suspend_user',
      });
      expect(audit).not.toBeNull();
      expect(audit.reason).toBe('Severe safety violation: phishing links.');

      // Reporter notified
      const reporterNotif = await Notification.findOne({
        userId: studentUser._id,
        type: 'report.outcome',
      });
      expect(reporterNotif).not.toBeNull();
      expect(reporterNotif.message).toContain('suspend_user');
    });

    test('actioning already resolved report returns 409 REPORT_ALREADY_RESOLVED', async () => {
      const report = await Report.create({
        reporterId: studentUser._id,
        targetType: 'project',
        targetId: testProject._id,
        reason: 'spam',
        status: 'dismissed',
        actionBy: moderatorUser._id,
        actionNote: 'Already dismissed',
      });

      const res = await request(app)
        .patch(`/api/admin/reports/${report._id}`)
        .set('Authorization', `Bearer ${moderatorToken}`)
        .send({
          action: 'warn',
          note: 'Another action attempt',
        });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('REPORT_ALREADY_RESOLVED');
    });
  });

  describe('4. Suspended User is Blocked on the Next Request', () => {
    test('suspended user is blocked on authenticated requests', async () => {
      // Bob currently has a valid token
      const meResBefore = await request(app)
        .get('/api/me')
        .set('Authorization', `Bearer ${secondStudentToken}`);
      expect(meResBefore.status).toBe(200);
      expect(meResBefore.body.data.email).toBe('bob@campus.edu');

      // Moderator reports and suspends Bob
      const report = await Report.create({
        reporterId: studentUser._id,
        targetType: 'user',
        targetId: secondStudentUser._id,
        reason: 'harassment',
      });

      await request(app)
        .patch(`/api/admin/reports/${report._id}`)
        .set('Authorization', `Bearer ${moderatorToken}`)
        .send({
          action: 'suspend_user',
          note: 'Harassment violations.',
        });

      // Next request with Bob's token must be rejected
      const meResAfter = await request(app)
        .get('/api/me')
        .set('Authorization', `Bearer ${secondStudentToken}`);

      expect(meResAfter.status).toBe(403);
      expect(meResAfter.body.error.code).toBe('ACCOUNT_SUSPENDED');
    });
  });

  describe('5. Admin Audit Log Listing (GET /api/admin/audit)', () => {
    test('moderator can view paginated audit logs', async () => {
      // Trigger a couple of moderator actions to populate audit log
      const report = await Report.create({
        reporterId: studentUser._id,
        targetType: 'project',
        targetId: testProject._id,
        reason: 'spam',
      });

      await request(app)
        .patch(`/api/admin/reports/${report._id}`)
        .set('Authorization', `Bearer ${moderatorToken}`)
        .send({
          action: 'dismiss',
          note: 'Audit test note',
        });

      const res = await request(app)
        .get('/api/admin/audit?page=1&limit=10')
        .set('Authorization', `Bearer ${moderatorToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.items)).toBe(true);
      expect(res.body.data.items.length).toBeGreaterThan(0);
      expect(res.body.data.total).toBeGreaterThan(0);
      expect(res.body.data.page).toBe(1);
      expect(res.body.data.limit).toBe(10);

      const latest = res.body.data.items[0];
      expect(latest.actorId).toBe(moderatorUser._id.toString());
      expect(latest.action).toBe('report.dismiss');
      expect(latest.reason).toBe('Audit test note');
    });
  });

  describe('6. Admin Platform Statistics (GET /api/admin/stats)', () => {
    test('returns exact users by role, organisations by status, projects by status, and open reports', async () => {
      // Clear data to establish exact counts
      await Report.deleteMany({});
      await Project.deleteMany({});
      await Organisation.deleteMany({});
      await User.deleteMany({});

      // Create users: 2 students, 2 requesters, 1 moderator
      await User.create([
        { name: 'S1', email: 's1@c.edu', passwordHash: 'hash123456789012', role: 'student' },
        { name: 'S2', email: 's2@c.edu', passwordHash: 'hash123456789012', role: 'student' },
        { name: 'R1', email: 'r1@c.edu', passwordHash: 'hash123456789012', role: 'requester' },
        { name: 'R2', email: 'r2@c.edu', passwordHash: 'hash123456789012', role: 'requester' },
        { name: 'M1', email: 'm1@c.edu', passwordHash: 'hash123456789012', role: 'moderator' },
      ]);

      const mod = await User.findOne({ email: 'm1@c.edu' });
      const modToken = signToken(mod);

      const r1 = await User.findOne({ email: 'r1@c.edu' });
      const s1 = await User.findOne({ email: 's1@c.edu' });

      // Create orgs: 2 verified, 1 pending, 1 rejected
      await Organisation.create([
        { ownerId: r1._id, name: 'Org 1', type: 'club', contactEmail: 'o1@c.edu', status: 'verified' },
        { ownerId: new mongoose.Types.ObjectId(), name: 'Org 2', type: 'club', contactEmail: 'o2@c.edu', status: 'verified' },
        { ownerId: new mongoose.Types.ObjectId(), name: 'Org 3', type: 'club', contactEmail: 'o3@c.edu', status: 'pending' },
        { ownerId: new mongoose.Types.ObjectId(), name: 'Org 4', type: 'club', contactEmail: 'o4@c.edu', status: 'rejected' },
      ]);

      const org1 = await Organisation.findOne({ name: 'Org 1' });

      // Create projects: 1 Draft, 2 Published, 1 Closed
      await Project.create([
        { orgId: org1._id, createdBy: r1._id, status: 'Draft' },
        { orgId: org1._id, createdBy: r1._id, status: 'Published' },
        { orgId: org1._id, createdBy: r1._id, status: 'Published' },
        { orgId: org1._id, createdBy: r1._id, status: 'Closed' },
      ]);

      // Create reports: 3 open, 1 dismissed, 1 actioned
      await Report.create([
        { reporterId: s1._id, targetType: 'user', targetId: r1._id, reason: 'spam', status: 'open' },
        { reporterId: s1._id, targetType: 'organisation', targetId: org1._id, reason: 'unsafe', status: 'open' },
        { reporterId: s1._id, targetType: 'project', targetId: new mongoose.Types.ObjectId(), reason: 'other', status: 'open' },
        { reporterId: s1._id, targetType: 'project', targetId: new mongoose.Types.ObjectId(), reason: 'spam', status: 'dismissed' },
        { reporterId: s1._id, targetType: 'user', targetId: new mongoose.Types.ObjectId(), reason: 'harassment', status: 'actioned' },
      ]);

      const res = await request(app)
        .get('/api/admin/stats')
        .set('Authorization', `Bearer ${modToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const { data } = res.body;

      // Users by role
      expect(data.users.student).toBe(2);
      expect(data.users.requester).toBe(2);
      expect(data.users.moderator).toBe(1);

      // Organisations by status
      expect(data.organisations.verified).toBe(2);
      expect(data.organisations.pending).toBe(1);
      expect(data.organisations.rejected).toBe(1);

      // Projects by status
      expect(data.projects.Draft).toBe(1);
      expect(data.projects.Published).toBe(2);
      expect(data.projects.Closed).toBe(1);
      expect(data.projects.Assigned).toBe(0);

      // Open reports
      expect(data.openReports).toBe(3);
      expect(data.reports.open).toBe(3);
      expect(data.reports.dismissed).toBe(1);
      expect(data.reports.actioned).toBe(1);
    });
  });

  describe('7. Admin Report Listing (GET /api/admin/reports)', () => {
    test('moderator can list reports and filter by status', async () => {
      await Report.create([
        { reporterId: studentUser._id, targetType: 'project', targetId: testProject._id, reason: 'spam', status: 'open' },
        { reporterId: secondStudentUser._id, targetType: 'organisation', targetId: org._id, reason: 'unsafe', status: 'dismissed' },
      ]);

      // All reports
      const resAll = await request(app)
        .get('/api/admin/reports')
        .set('Authorization', `Bearer ${moderatorToken}`);
      expect(resAll.status).toBe(200);
      expect(resAll.body.data.items.length).toBe(2);

      // Filtered by status=open
      const resOpen = await request(app)
        .get('/api/admin/reports?status=open')
        .set('Authorization', `Bearer ${moderatorToken}`);
      expect(resOpen.status).toBe(200);
      expect(resOpen.body.data.items.length).toBe(1);
      expect(resOpen.body.data.items[0].status).toBe('open');

      // Filtered by status=dismissed
      const resDismissed = await request(app)
        .get('/api/admin/reports?status=dismissed')
        .set('Authorization', `Bearer ${moderatorToken}`);
      expect(resDismissed.status).toBe(200);
      expect(resDismissed.body.data.items.length).toBe(1);
      expect(resDismissed.body.data.items[0].status).toBe('dismissed');
    });
  });
});
