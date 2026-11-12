import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { Project } from '../../src/models/Project.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Application } from '../../src/models/Application.js';
import { EmailLog } from '../../src/models/EmailLog.js';
import { signToken } from '../../src/services/authService.js';
import { registerListeners } from '../../src/services/listeners/index.js';
import { emailService, setCustomAdapter, hashEmail } from '../../src/services/emailService.js';
import { templates, escapeHtml } from '../../src/templates/email/index.js';
import { runDeadlineReminders } from '../../src/jobs/deadlineRemindersJob.js';

describe('Integration: Transactional Email Service (services/emailService.js)', () => {
  let mongoReplSet;
  let app;

  let moderatorUser;
  let moderatorToken;

  let requesterUser;

  let studentUser;

  let org;

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(mongoReplSet.getUri());

    await User.init();
    await StudentProfile.init();
    await Project.init();
    await Organisation.init();
    await Application.init();
    await EmailLog.init();

    app = createApp();
    registerListeners();
  });

  afterAll(async () => {
    setCustomAdapter(null);
    await mongoose.disconnect();
    await mongoReplSet.stop();
  });

  beforeEach(async () => {
    setCustomAdapter(null);
    await User.deleteMany({});
    await StudentProfile.deleteMany({});
    await Project.deleteMany({});
    await Organisation.deleteMany({});
    await Application.deleteMany({});
    await EmailLog.deleteMany({});

    moderatorUser = await User.create({
      email: 'mod@skillbridge.edu',
      name: 'Mod User',
      passwordHash: 'dummy_hash_for_testing_12345',
      role: 'moderator',
    });
    moderatorToken = signToken(moderatorUser);

    requesterUser = await User.create({
      email: 'requester@univ.edu',
      name: 'Requester User',
      passwordHash: 'dummy_hash_for_testing_12345',
      role: 'requester',
      emailNotifications: true,
    });

    studentUser = await User.create({
      email: 'student@univ.edu',
      name: 'Student User',
      passwordHash: 'dummy_hash_for_testing_12345',
      role: 'student',
      emailNotifications: true,
    });

    await StudentProfile.create({
      userId: studentUser._id,
      bio: 'Enthusiastic CS student eager to contribute to sustainability.',
      skills: [{ name: 'react', level: 4 }],
      weeklyHours: 10,
    });

    org = await Organisation.create({
      ownerId: requesterUser._id,
      name: 'Solar Energy Lab',
      type: 'department',
      contactEmail: 'solar@univ.edu',
      status: 'pending',
    });
  });

  describe('1. Console Provider Adapter and Hash Anonymization', () => {
    it('dispatches email via console adapter and logs anonymized entry in EmailLog', async () => {
      const result = await emailService.send({
        to: 'student@univ.edu',
        template: 'task_assigned',
        data: {
          taskTitle: 'Audit Solar Inverters',
          dueDate: new Date(),
          link: '/projects/123',
        },
      });

      expect(result.success).toBe(true);
      expect(result.status).toBe('sent');
      expect(result.attempts).toBe(1);

      const logs = await EmailLog.find({ template: 'task_assigned' });
      expect(logs).toHaveLength(1);
      expect(logs[0].status).toBe('sent');
      expect(logs[0].attempts).toBe(1);
      expect(logs[0].error).toBeNull();
      // Ensure raw email is not stored; stored as <hash>@univ.edu
      expect(logs[0].to).not.toBe('student@univ.edu');
      expect(logs[0].to).toContain('@univ.edu');
      expect(logs[0].to).toBe(hashEmail('student@univ.edu'));
    });
  });

  describe('2. Retry Behavior with Failing Adapter', () => {
    it('retries with backoff and succeeds if a later attempt succeeds', async () => {
      let callCount = 0;
      const flakAdapter = {
        name: 'flaky',
        sendMail: async () => {
          callCount++;
          if (callCount < 3) {
            throw new Error(`Transient network failure attempt ${callCount}`);
          }
          return { messageId: 'flaky-success' };
        },
      };

      setCustomAdapter(flakAdapter);

      const result = await emailService.send({
        to: 'requester@univ.edu',
        template: 'org_verified',
        data: { orgName: 'Solar Energy Lab' },
        maxAttempts: 3,
        backoffMs: 10,
      });

      expect(callCount).toBe(3);
      expect(result.success).toBe(true);
      expect(result.status).toBe('sent');
      expect(result.attempts).toBe(3);

      const log = await EmailLog.findOne({ template: 'org_verified' });
      expect(log).toBeDefined();
      expect(log.status).toBe('sent');
      expect(log.attempts).toBe(3);
      expect(log.error).toBeNull();
    });

    it('retries up to 3 times, never throws into caller, and logs failure on permanent error', async () => {
      let callCount = 0;
      const failingAdapter = {
        name: 'failing',
        sendMail: async () => {
          callCount++;
          throw new Error('SMTP connection refused');
        },
      };

      setCustomAdapter(failingAdapter);

      const result = await emailService.send({
        to: 'requester@univ.edu',
        template: 'org_verified',
        data: { orgName: 'Solar Energy Lab' },
        maxAttempts: 3,
        backoffMs: 10,
      });

      expect(callCount).toBe(3);
      expect(result.success).toBe(false);
      expect(result.status).toBe('failed');
      expect(result.attempts).toBe(3);
      expect(result.error).toContain('SMTP connection refused');

      const log = await EmailLog.findOne({ template: 'org_verified' });
      expect(log).toBeDefined();
      expect(log.status).toBe('failed');
      expect(log.attempts).toBe(3);
      expect(log.error).toContain('SMTP connection refused');
    });
  });

  describe('3. Template Escaping Safety', () => {
    it('escapes special characters in all email templates preventing HTML injection', () => {
      const maliciousPayload = {
        orgName: 'Lab <script>alert("xss")</script> & "Co"',
        reason: 'Failed because <img src="x" onerror="alert(1)"> & \'bad\'',
        resetUrl: 'https://skillbridge.edu/reset?token=<script>&key="1"',
        taskTitle: 'Build <svg onload=alert(2)> Dashboard',
        dueDate: new Date('2026-11-20T12:00:00Z'),
        link: 'https://skillbridge.edu/projects?q="<xss>"',
      };

      // Test org_verified
      const verified = templates.org_verified(maliciousPayload);
      expect(verified.html).not.toContain('<script>');
      expect(verified.html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
      expect(verified.html).toContain('&amp;');

      // Test org_rejected
      const rejected = templates.org_rejected(maliciousPayload);
      expect(rejected.html).not.toContain('<img');
      expect(rejected.html).toContain('&lt;img src=&quot;x&quot;');
      expect(rejected.html).toContain('&#39;bad&#39;');

      // Test password_reset
      const pw = templates.password_reset(maliciousPayload);
      expect(pw.html).not.toContain('<script>');
      expect(pw.html).toContain('&lt;script&gt;');

      // Test task_assigned
      const assigned = templates.task_assigned(maliciousPayload);
      expect(assigned.html).not.toContain('<svg');
      expect(assigned.html).toContain('&lt;svg onload=alert(2)&gt;');

      // Test deadline_reminder
      const deadline = templates.deadline_reminder(maliciousPayload);
      expect(deadline.html).not.toContain('<svg');
      expect(deadline.html).toContain('&lt;svg onload=alert(2)&gt;');

      // Test escapeHtml helper directly
      expect(escapeHtml(null)).toBe('');
      expect(escapeHtml('Normal text')).toBe('Normal text');
    });
  });

  describe('4. User Notification Preference (emailNotifications)', () => {
    it('skips non-essential emails when user.emailNotifications is false', async () => {
      let adapterCalled = false;
      setCustomAdapter({
        name: 'tracking',
        sendMail: async () => {
          adapterCalled = true;
          return { messageId: '1' };
        },
      });

      // Update student preference to false
      studentUser.emailNotifications = false;
      await studentUser.save();

      const result = await emailService.send({
        to: studentUser.email,
        template: 'task_assigned',
        data: { taskTitle: 'Telemetry App' },
        user: studentUser,
        isEssential: false,
      });

      expect(result.status).toBe('skipped');
      expect(result.success).toBe(true);
      expect(adapterCalled).toBe(false);

      const log = await EmailLog.findOne({ template: 'task_assigned' });
      expect(log.status).toBe('skipped');
      expect(log.attempts).toBe(0);
    });

    it('always sends essential emails (password_reset) even when user.emailNotifications is false', async () => {
      let adapterCalled = false;
      setCustomAdapter({
        name: 'tracking',
        sendMail: async () => {
          adapterCalled = true;
          return { messageId: '1' };
        },
      });

      // Update student preference to false
      studentUser.emailNotifications = false;
      await studentUser.save();

      const result = await emailService.send({
        to: studentUser.email,
        template: 'password_reset',
        data: { resetUrl: 'https://skillbridge.edu/reset?t=abc' },
        user: studentUser,
        isEssential: true,
      });

      expect(result.status).toBe('sent');
      expect(result.success).toBe(true);
      expect(adapterCalled).toBe(true);

      const log = await EmailLog.findOne({ template: 'password_reset' });
      expect(log.status).toBe('sent');
      expect(log.attempts).toBe(1);
    });
  });

  describe('5. Failing Email Does Not Break Original Domain Action', () => {
    it('failing email adapter during moderator org verification does not disrupt approval', async () => {
      setCustomAdapter({
        name: 'failing',
        sendMail: async () => {
          throw new Error('SMTP server down');
        },
      });

      const res = await request(app)
        .patch(`/api/admin/orgs/${org._id}/verify`)
        .set('Authorization', `Bearer ${moderatorToken}`)
        .send({ decision: 'approve' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('verified');

      const updatedOrg = await Organisation.findById(org._id);
      expect(updatedOrg.status).toBe('verified');
    });

    it('failing email adapter during moderator org rejection does not disrupt rejection', async () => {
      setCustomAdapter({
        name: 'failing',
        sendMail: async () => {
          throw new Error('SMTP server down');
        },
      });

      const res = await request(app)
        .patch(`/api/admin/orgs/${org._id}/verify`)
        .set('Authorization', `Bearer ${moderatorToken}`)
        .send({ decision: 'reject', reason: 'Insufficient campus documentation' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('rejected');

      const updatedOrg = await Organisation.findById(org._id);
      expect(updatedOrg.status).toBe('rejected');
    });

    it('failing email adapter during deadlineReminders job does not break job execution', async () => {
      setCustomAdapter({
        name: 'failing',
        sendMail: async () => {
          throw new Error('SMTP server down');
        },
      });

      const now = new Date();
      await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Assigned',
        assignedTo: studentUser._id,
        deadlineReminderSent: false,
        removed: false,
        scopeCard: {
          title: 'Upcoming Project Task',
          dueDate: new Date(now.getTime() + 24 * 60 * 60 * 1000), // due in 24h
        },
      });

      const result = await runDeadlineReminders(now);
      expect(result.remindedCount).toBe(1);

      const updatedProject = await Project.findOne({ assignedTo: studentUser._id });
      expect(updatedProject.deadlineReminderSent).toBe(true);
    });
  });
});
