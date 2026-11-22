import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import config from '../../src/config/env.js';
import { User } from '../../src/models/User.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Project } from '../../src/models/Project.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { Application } from '../../src/models/Application.js';
import { Submission } from '../../src/models/Submission.js';
import { Feedback } from '../../src/models/Feedback.js';
import { CoinLedger } from '../../src/models/CoinLedger.js';
import { Notification } from '../../src/models/Notification.js';
import { ActivityDay } from '../../src/models/ActivityDay.js';
import { AuditLog } from '../../src/models/AuditLog.js';
import { registerListeners } from '../../src/services/listeners/index.js';
import { seedModerator } from '../../scripts/seedModerator.js';

describe('E2E: Complete SkillBridge Core Journey', () => {
  let mongoReplSet;
  let app;

  const waitFor = async (predicate, timeoutMs = 4000, intervalMs = 50) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
      const result = await predicate();
      if (result) return result;
    }
    return predicate();
  };

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(mongoReplSet.getUri());

    await User.init();
    await Organisation.init();
    await Project.init();
    await StudentProfile.init();
    await Application.init();
    await Submission.init();
    await Feedback.init();
    await CoinLedger.init();
    await Notification.init();
    await ActivityDay.init();
    await AuditLog.init();

    app = createApp();
    registerListeners();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoReplSet) {
      await mongoReplSet.stop();
    }
  });

  test('one end-to-end scenario covering the entire platform lifecycle', async () => {
    // -------------------------------------------------------------------------
    // 1. Seed a moderator
    // -------------------------------------------------------------------------
    const seededMod = await seedModerator();
    expect(seededMod).toBeDefined();
    expect(seededMod.role).toBe('moderator');

    // Moderator logs in via API
    const modLoginRes = await request(app)
      .post('/api/auth/login')
      .send({
        email: config.MODERATOR_EMAIL,
        password: config.MODERATOR_PASSWORD,
      });

    expect(modLoginRes.status).toBe(200);
    expect(modLoginRes.body.success).toBe(true);
    const moderatorToken = modLoginRes.body.data.token;
    expect(moderatorToken).toBeDefined();

    // -------------------------------------------------------------------------
    // 2. Register a requester and two students
    // -------------------------------------------------------------------------
    // Register Requester
    const requesterRegRes = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Campus Tech Club Lead',
        email: 'requester.e2e@campus.edu',
        password: 'Password123!',
        role: 'requester',
        college: 'State University',
      });

    expect(requesterRegRes.status).toBe(201);
    expect(requesterRegRes.body.success).toBe(true);
    const requesterToken = requesterRegRes.body.data.token;

    // Register Student 1 (Alice)
    const student1RegRes = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Alice Student',
        email: 'alice.student.e2e@campus.edu',
        password: 'Password123!',
        role: 'student',
        college: 'State University',
      });

    expect(student1RegRes.status).toBe(201);
    const student1Token = student1RegRes.body.data.token;
    const student1Id = student1RegRes.body.data.user.id;

    // Register Student 2 (Bob)
    const student2RegRes = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Bob Student',
        email: 'bob.student.e2e@campus.edu',
        password: 'Password123!',
        role: 'student',
        college: 'State University',
      });

    expect(student2RegRes.status).toBe(201);
    const student2Token = student2RegRes.body.data.token;
    const student2Id = student2RegRes.body.data.user.id;

    // Wait for signup bonus (+100) to credit for both students
    await waitFor(async () => {
      const u1 = await User.findById(student1Id);
      const u2 = await User.findById(student2Id);
      return u1?.coinBalance >= 100 && u2?.coinBalance >= 100;
    });

    // Complete Alice's profile (awards +10 profile completion bonus)
    const profileAliceRes = await request(app)
      .put('/api/students/me')
      .set('Authorization', `Bearer ${student1Token}`)
      .send({
        bio: 'Passionate digital designer and Figma expert eager for micro-work projects on campus.',
        weeklyHours: 12,
        skills: [
          { name: 'graphic-design', level: 3 },
          { name: 'figma', level: 2 },
          { name: 'branding-identity', level: 2 },
        ],
        links: [{ url: 'https://alice.design', label: 'Portfolio' }],
      });

    expect(profileAliceRes.status).toBe(200);

    // Complete Bob's profile
    const profileBobRes = await request(app)
      .put('/api/students/me')
      .set('Authorization', `Bearer ${student2Token}`)
      .send({
        bio: 'Front-end web enthusiast and creative graphics illustrator on campus community.',
        weeklyHours: 10,
        skills: [
          { name: 'graphic-design', level: 2 },
          { name: 'illustration', level: 2 },
          { name: 'copywriting', level: 2 },
        ],
        links: [{ url: 'https://bob.codes', label: 'Portfolio' }],
      });

    expect(profileBobRes.status).toBe(200);

    // Wait for profile completion coins (+10) to settle
    await waitFor(async () => {
      const u1 = await User.findById(student1Id);
      return u1?.coinBalance >= 110;
    });

    // -------------------------------------------------------------------------
    // 3. The requester creates an organisation
    // -------------------------------------------------------------------------
    const createOrgRes = await request(app)
      .post('/api/orgs')
      .set('Authorization', `Bearer ${requesterToken}`)
      .send({
        name: 'Campus Media Department',
        type: 'department',
        description: 'University media and communications lab for student creative works.',
        contactEmail: 'media@campus.edu',
        website: 'https://media.campus.edu',
      });

    expect(createOrgRes.status).toBe(201);
    expect(createOrgRes.body.success).toBe(true);
    expect(createOrgRes.body.data.status).toBe('pending');
    const orgId = createOrgRes.body.data.id;

    // -------------------------------------------------------------------------
    // 4. The moderator approves it
    // -------------------------------------------------------------------------
    const verifyOrgRes = await request(app)
      .patch(`/api/admin/orgs/${orgId}/verify`)
      .set('Authorization', `Bearer ${moderatorToken}`)
      .send({
        decision: 'approve',
      });

    expect(verifyOrgRes.status).toBe(200);
    expect(verifyOrgRes.body.success).toBe(true);
    expect(verifyOrgRes.body.data.status).toBe('verified');

    // -------------------------------------------------------------------------
    // 5. The requester drafts and publishes a task
    // -------------------------------------------------------------------------
    const dueDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();

    // Draft task
    const draftTaskRes = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${requesterToken}`)
      .send({
        scopeCard: {
          title: 'Design Campus Spring Fest Poster',
          summary: 'Design high-visibility event posters for the annual campus Spring Fest.',
          deliverable: 'Figma source files and exported high-resolution PNG & PDF assets.',
          acceptanceCriteria: [
            'Adheres to university brand guidelines with complete schedule',
            'Delivered in high-resolution PNG and PDF formats',
          ],
          skills: [{ name: 'graphic-design', level: 2 }],
          effortHours: 8,
          dueDate,
          compensation: 'volunteer',
          revisionLimit: 2,
        },
      });

    expect(draftTaskRes.status).toBe(201);
    expect(draftTaskRes.body.data.status).toBe('Draft');
    const projectId = draftTaskRes.body.data.id;

    // Publish task
    const publishRes = await request(app)
      .post(`/api/projects/${projectId}/publish`)
      .set('Authorization', `Bearer ${requesterToken}`)
      .send({ isUrgent: true });

    expect(publishRes.status).toBe(200);
    expect(publishRes.body.data.status).toBe('Published');

    // -------------------------------------------------------------------------
    // 6. Both students apply
    // -------------------------------------------------------------------------
    // Student 1 (Alice) applies
    const applyAliceRes = await request(app)
      .post(`/api/projects/${projectId}/apply`)
      .set('Authorization', `Bearer ${student1Token}`)
      .send({
        note: 'I have extensive experience with festival posters in Figma.',
      });

    expect(applyAliceRes.status).toBe(201);
    expect(applyAliceRes.body.data.status).toBe('applied');
    const appAliceId = applyAliceRes.body.data.id;

    // Student 2 (Bob) applies
    const applyBobRes = await request(app)
      .post(`/api/projects/${projectId}/apply`)
      .set('Authorization', `Bearer ${student2Token}`)
      .send({
        note: 'Excited to contribute to our campus Spring Fest branding!',
      });

    expect(applyBobRes.status).toBe(201);
    expect(applyBobRes.body.data.status).toBe('applied');
    const appBobId = applyBobRes.body.data.id;

    // -------------------------------------------------------------------------
    // 7. The requester selects one; the other is rejected
    // -------------------------------------------------------------------------
    const selectRes = await request(app)
      .patch(`/api/applications/${appAliceId}`)
      .set('Authorization', `Bearer ${requesterToken}`)
      .send({
        action: 'select',
      });

    expect(selectRes.status).toBe(200);
    expect(selectRes.body.data.status).toBe('selected');

    // Bob's application is rejected atomically
    const bobApp = await Application.findById(appBobId);
    expect(bobApp.status).toBe('rejected');

    // Project is now Assigned to Alice
    const assignedProject = await Project.findById(projectId);
    expect(assignedProject.status).toBe('Assigned');
    expect(assignedProject.assignedTo.toString()).toBe(student1Id);

    // -------------------------------------------------------------------------
    // 8. The student submits
    // -------------------------------------------------------------------------
    const submit1Res = await request(app)
      .post(`/api/projects/${projectId}/submit`)
      .set('Authorization', `Bearer ${student1Token}`)
      .send({
        links: [{ label: 'Figma Project', url: 'https://figma.com/file/spring-fest-v1' }],
        note: 'Initial layout draft ready for review.',
      });

    expect(submit1Res.status).toBe(201);
    expect(submit1Res.body.data.revisionNo).toBe(1);
    expect(submit1Res.body.data.status).toBe('submitted');
    const submission1Id = submit1Res.body.data.id;

    const projectAfterSub1 = await Project.findById(projectId);
    expect(projectAfterSub1.status).toBe('Submitted');

    // -------------------------------------------------------------------------
    // 9. The requester requests a revision
    // -------------------------------------------------------------------------
    const revisionRes = await request(app)
      .patch(`/api/submissions/${submission1Id}`)
      .set('Authorization', `Bearer ${requesterToken}`)
      .send({
        action: 'request_revision',
        comment: 'Great layout! Please increase the date typography contrast and align the campus logo.',
      });

    expect(revisionRes.status).toBe(200);
    expect(revisionRes.body.data.status).toBe('revision_requested');

    const projectAfterRev = await Project.findById(projectId);
    expect(projectAfterRev.status).toBe('Revision');

    // -------------------------------------------------------------------------
    // 10. The student resubmits
    // -------------------------------------------------------------------------
    const submit2Res = await request(app)
      .post(`/api/projects/${projectId}/submit`)
      .set('Authorization', `Bearer ${student1Token}`)
      .send({
        links: [{ label: 'Figma Project V2', url: 'https://figma.com/file/spring-fest-v2' }],
        note: 'Updated typography with bold contrast and perfectly aligned campus emblem.',
      });

    expect(submit2Res.status).toBe(201);
    expect(submit2Res.body.data.revisionNo).toBe(2);
    expect(submit2Res.body.data.status).toBe('submitted');
    const submission2Id = submit2Res.body.data.id;

    const projectAfterSub2 = await Project.findById(projectId);
    expect(projectAfterSub2.status).toBe('Submitted');

    // -------------------------------------------------------------------------
    // 11. The requester accepts
    // -------------------------------------------------------------------------
    const acceptRes = await request(app)
      .patch(`/api/submissions/${submission2Id}`)
      .set('Authorization', `Bearer ${requesterToken}`)
      .send({
        action: 'accept',
        comment: 'Outstanding improvements! Work is accepted.',
      });

    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.data.status).toBe('accepted');

    const projectAfterAccept = await Project.findById(projectId);
    expect(projectAfterAccept.status).toBe('Accepted');

    // Wait for submission.accepted rewards to credit (+20 task_accepted, +15 first_task)
    // Alice had 110 (100 signup + 10 profile), now should have 110 + 20 + 15 = 145
    await waitFor(async () => {
      const u = await User.findById(student1Id);
      return u?.coinBalance >= 145;
    });

    // -------------------------------------------------------------------------
    // 12. Both leave feedback
    // -------------------------------------------------------------------------
    // Student Alice reviews requester
    const studentFeedbackRes = await request(app)
      .post(`/api/projects/${projectId}/feedback`)
      .set('Authorization', `Bearer ${student1Token}`)
      .send({
        ratings: {
          clarity: 5,
          responsiveness: 5,
          fairness: 5,
        },
        tags: ['clear_requirements', 'prompt_feedback'],
        comment: 'Fantastic requester with clear expectations and constructive feedback!',
      });

    expect(studentFeedbackRes.status).toBe(201);
    expect(studentFeedbackRes.body.success).toBe(true);

    // Requester reviews Alice
    const requesterFeedbackRes = await request(app)
      .post(`/api/projects/${projectId}/feedback`)
      .set('Authorization', `Bearer ${requesterToken}`)
      .send({
        ratings: {
          quality: 5,
          communication: 5,
          timeliness: 5,
        },
        tags: ['responsive', 'high_quality_work'],
        comment: 'Alice delivered professional work promptly and incorporated revisions skillfully.',
      });

    expect(requesterFeedbackRes.status).toBe(201);
    expect(requesterFeedbackRes.body.success).toBe(true);

    // -------------------------------------------------------------------------
    // 13. The reviews reveal and the project closes
    // -------------------------------------------------------------------------
    // Wait for project status to become Closed and reviews revealed
    await waitFor(async () => {
      const p = await Project.findById(projectId);
      return p?.status === 'Closed';
    });

    const closedProject = await Project.findById(projectId);
    expect(closedProject.status).toBe('Closed');
    expect(closedProject.closedAt).toBeDefined();

    // Feedback endpoint now shows revealed ratings for both
    const feedbackListRes = await request(app)
      .get(`/api/projects/${projectId}/feedback`)
      .set('Authorization', `Bearer ${student1Token}`);

    expect(feedbackListRes.status).toBe(200);
    expect(feedbackListRes.body.data.revealed).toBe(true);
    expect(feedbackListRes.body.data.myFeedback).toBeDefined();
    expect(feedbackListRes.body.data.counterpartFeedback).toBeDefined();

    // Wait for feedback_good bonus (+5) to credit to Alice (overall 5.0 >= 4.0)
    // 145 + 5 = 150
    await waitFor(async () => {
      const u = await User.findById(student1Id);
      return u?.coinBalance === 150;
    });

    // -------------------------------------------------------------------------
    // 14. Assert coin balances and ledger entries, the streak, notifications,
    //     the dashboard numbers and the passport.
    // -------------------------------------------------------------------------

    // A. Coin Balances & Ledger Entries
    const walletRes = await request(app)
      .get('/api/wallet')
      .set('Authorization', `Bearer ${student1Token}`);

    expect(walletRes.status).toBe(200);
    expect(walletRes.body.data.balance).toBe(150);

    const aliceLedger = await CoinLedger.find({ userId: student1Id });
    const reasons = aliceLedger.map((e) => e.reason);
    expect(reasons).toContain('signup_bonus');
    expect(reasons).toContain('profile_complete');
    expect(reasons).toContain('task_accepted');
    expect(reasons).toContain('first_task');
    expect(reasons).toContain('feedback_good');

    // B. Streak
    const streakRes = await request(app)
      .get('/api/streak')
      .set('Authorization', `Bearer ${student1Token}`);

    expect(streakRes.status).toBe(200);
    expect(streakRes.body.data.current).toBeGreaterThanOrEqual(1);
    expect(streakRes.body.data.activeToday).toBe(true);

    // Wait for feedback.revealed notification to be dispatched
    await waitFor(async () => {
      const notifs = await Notification.find({ userId: student1Id, type: 'feedback.revealed' });
      return notifs.length > 0;
    });

    // C. Notifications
    // Student 1 notifications
    const student1NotifRes = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${student1Token}`);

    expect(student1NotifRes.status).toBe(200);
    const s1Types = student1NotifRes.body.data.items.map((n) => n.type);
    expect(s1Types).toContain('project.assigned');
    expect(s1Types).toContain('revision.requested');
    expect(s1Types).toContain('submission.accepted');
    expect(s1Types).toContain('feedback.revealed');

    // Student 2 (rejected) notifications
    const student2NotifRes = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${student2Token}`);

    expect(student2NotifRes.status).toBe(200);
    const s2Types = student2NotifRes.body.data.items.map((n) => n.type);
    expect(s2Types).toContain('application.rejected');

    // Requester notifications
    const requesterNotifRes = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${requesterToken}`);

    expect(requesterNotifRes.status).toBe(200);
    const reqTypes = requesterNotifRes.body.data.items.map((n) => n.type);
    expect(reqTypes).toContain('application.created');
    expect(reqTypes).toContain('submission.created');

    // D. Dashboard Numbers
    // Student Dashboard
    const studentDashRes = await request(app)
      .get('/api/dashboard/student')
      .set('Authorization', `Bearer ${student1Token}`);

    expect(studentDashRes.status).toBe(200);
    const sDash = studentDashRes.body.data;
    expect(sDash.wallet.balance).toBe(150);
    expect(sDash.streak.activeToday).toBe(true);
    expect(sDash.activeTasks).toHaveLength(0); // Task is now Closed!
    expect(sDash.recentApplications.length).toBeGreaterThanOrEqual(1);
    expect(sDash.recentFeedback.length).toBeGreaterThanOrEqual(1);
    expect(sDash.recentFeedback[0].overall).toBe(5);

    // Requester Dashboard
    const reqDashRes = await request(app)
      .get('/api/dashboard/requester')
      .set('Authorization', `Bearer ${requesterToken}`);

    expect(reqDashRes.status).toBe(200);
    const rDash = reqDashRes.body.data;
    expect(rDash.taskCounts.Closed).toBe(1);
    expect(rDash.publishedTasks).toHaveLength(0);
    expect(rDash.reviewQueue).toHaveLength(0);
    expect(rDash.feedbackToGive).toHaveLength(0);
    expect(rDash.organisation.status).toBe('verified');
    expect(rDash.organisation.ratingAvg).toBe(5);

    // E. Passport
    const passportRes = await request(app)
      .get('/api/passport/me')
      .set('Authorization', `Bearer ${student1Token}`);

    expect(passportRes.status).toBe(200);
    const passport = passportRes.body.data;
    expect(passport.totals.tasks).toBe(1);
    expect(passport.totals.hours).toBe(8);
    expect(passport.averageRating).toBe(5);
    expect(passport.completedTasks).toHaveLength(1);
    expect(passport.completedTasks[0].title).toBe('Design Campus Spring Fest Poster');
    expect(passport.completedTasks[0].ratingReceived).toBe(5);
    expect(passport.badges).toContain('first_task');
    expect(passport.badges).toContain('five_star');
    expect(passport.skills.some((s) => s.name === 'graphic-design')).toBe(true);

    // Passport PDF generation
    const pdfRes = await request(app)
      .get('/api/passport/me/pdf')
      .set('Authorization', `Bearer ${student1Token}`);

    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toBe('application/pdf');
    expect(pdfRes.body).toBeDefined();
  });
});
