import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { User } from '../../src/models/User.js';
import { Organisation } from '../../src/models/Organisation.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { Project } from '../../src/models/Project.js';
import { Submission } from '../../src/models/Submission.js';
import { Feedback } from '../../src/models/Feedback.js';
import { Notification } from '../../src/models/Notification.js';
import { runOnce, stopJobs } from '../../src/jobs/index.js';
import { on, EVENTS } from '../../src/utils/events.js';
import { registerNotificationListeners } from '../../src/services/listeners/notificationListeners.js';

describe('Integration: Scheduled Background Jobs (Core Jobs)', () => {
  let mongoServer;

  let requesterUser;
  let studentUser;
  let org;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    registerNotificationListeners();
  });

  afterAll(async () => {
    stopJobs();
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    stopJobs();
    const collections = mongoose.connection.collections;
    for (const key of Object.keys(collections)) {
      await collections[key].deleteMany({});
    }

    // 1. Create Requester & Organisation
    requesterUser = await User.create({
      name: 'Dr. Alan Requester',
      email: 'requester@skillbridge.edu',
      passwordHash: 'hashed123456789012',
      role: 'requester',
    });

    org = await Organisation.create({
      ownerId: requesterUser._id,
      name: 'Robotics Lab',
      type: 'department',
      contactEmail: 'robotics@skillbridge.edu',
      status: 'verified',
    });

    // 2. Create Student & Profile
    studentUser = await User.create({
      name: 'Bob Student',
      email: 'student@skillbridge.edu',
      passwordHash: 'hashed123456789012',
      role: 'student',
    });

    await StudentProfile.create({
      userId: studentUser._id,
      bio: 'Enthusiastic embedded robotics builder',
    });
  });

  describe('1. ghostCheck Job', () => {
    test('flags inactive assigned tasks > 3 days past due with no submissions and notifies both parties', async () => {
      const clockNow = new Date('2026-11-10T10:00:00.000Z');
      const fourDaysAgo = new Date(clockNow.getTime() - 4 * 24 * 60 * 60 * 1000);

      // Task A: Assigned, due 4 days ago, NO submissions -> Should be ghost-flagged
      const ghostTask = await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Assigned',
        assignedTo: studentUser._id,
        assignedAt: new Date(clockNow.getTime() - 10 * 24 * 60 * 60 * 1000),
        ghostFlagged: false,
        scopeCard: {
          title: 'Autonomous Drone Navigation',
          summary: 'Build drone navigation software',
          deliverable: 'ROS package',
          dueDate: fourDaysAgo,
          effortHours: 20,
        },
      });

      // Task B: Assigned, due 4 days ago, HAS a submission -> Should NOT be ghost-flagged
      const submittedTask = await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Assigned',
        assignedTo: studentUser._id,
        assignedAt: new Date(clockNow.getTime() - 10 * 24 * 60 * 60 * 1000),
        ghostFlagged: false,
        scopeCard: {
          title: 'Robotic Arm Controller',
          summary: 'Firmware controller',
          deliverable: 'C++ source code',
          dueDate: fourDaysAgo,
          effortHours: 15,
        },
      });

      await Submission.create({
        projectId: submittedTask._id,
        studentId: studentUser._id,
        revisionNo: 1,
        links: [{ label: 'PR', url: 'https://github.com/org/repo/pull/1' }],
        note: 'First draft',
        status: 'submitted',
      });

      const ghostedEvents = [];
      const unsub = on(EVENTS.ASSIGNMENT_GHOSTED, (payload) => ghostedEvents.push(payload));

      // Execute ghostCheck
      const runResult = await runOnce('ghostCheck', clockNow, { key: 'ghost-run-1' });
      expect(runResult.success).toBe(true);
      expect(runResult.result.ghostFlaggedCount).toBe(1);

      // Verify event emitted
      expect(ghostedEvents).toHaveLength(1);
      expect(ghostedEvents[0].projectId).toBe(ghostTask._id.toString());
      expect(ghostedEvents[0].studentId).toBe(studentUser._id.toString());

      // Verify task A ghostFlagged: true
      const updatedGhostTask = await Project.findById(ghostTask._id);
      expect(updatedGhostTask.ghostFlagged).toBe(true);

      // Verify task B was NOT ghostFlagged
      const updatedSubmittedTask = await Project.findById(submittedTask._id);
      expect(updatedSubmittedTask.ghostFlagged).toBe(false);

      // Verify both student and requester received in-app notifications
      const studentNotif = await Notification.findOne({
        userId: studentUser._id,
        type: 'assignment.ghosted',
      });
      expect(studentNotif).not.toBeNull();
      expect(studentNotif.title).toBe('Task Inactive');
      expect(studentNotif.message).toContain('Autonomous Drone Navigation');

      const requesterNotif = await Notification.findOne({
        userId: requesterUser._id,
        type: 'assignment.ghosted',
      });
      expect(requesterNotif).not.toBeNull();
      expect(requesterNotif.title).toBe('Task Inactive');
      expect(requesterNotif.message).toContain('Autonomous Drone Navigation');

      // Second run: nothing new (idempotent across runs)
      const secondRunResult = await runOnce('ghostCheck', clockNow, { key: 'ghost-run-2' });
      expect(secondRunResult.success).toBe(true);
      expect(secondRunResult.result.ghostFlaggedCount).toBe(0);

      // Total notifications should still be 2
      const totalNotifs = await Notification.countDocuments({ type: 'assignment.ghosted' });
      expect(totalNotifs).toBe(2);

      unsub();
    });
  });

  describe('2. deadlineReminders Job', () => {
    test('notifies assigned students for tasks due within 48 hours once per task', async () => {
      const clockNow = new Date('2026-11-10T09:00:00.000Z');

      // Task 1: Due in 24 hours -> within 48h window -> Should be reminded
      const dueSoonTask = await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Assigned',
        assignedTo: studentUser._id,
        deadlineReminderSent: false,
        scopeCard: {
          title: 'Rover Telemetry Dashboard',
          summary: 'Build React UI',
          deliverable: 'Web app',
          dueDate: new Date(clockNow.getTime() + 24 * 60 * 60 * 1000),
          effortHours: 10,
        },
      });

      // Task 2: Due in 72 hours -> outside 48h window -> Should NOT be reminded
      const futureTask = await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Assigned',
        assignedTo: studentUser._id,
        deadlineReminderSent: false,
        scopeCard: {
          title: 'Long-term Sensor Calibration',
          summary: 'Calibration routines',
          deliverable: 'Python scripts',
          dueDate: new Date(clockNow.getTime() + 72 * 60 * 60 * 1000),
          effortHours: 20,
        },
      });

      const res = await runOnce('deadlineReminders', clockNow, { key: 'reminders-1' });
      expect(res.success).toBe(true);
      expect(res.result.remindedCount).toBe(1);

      // Task 1 now has deadlineReminderSent: true
      const updatedDueSoon = await Project.findById(dueSoonTask._id);
      expect(updatedDueSoon.deadlineReminderSent).toBe(true);

      // Task 2 still has deadlineReminderSent: false
      const updatedFuture = await Project.findById(futureTask._id);
      expect(updatedFuture.deadlineReminderSent).toBe(false);

      // Student received deadline notification
      const studentNotif = await Notification.findOne({
        userId: studentUser._id,
        type: 'project.deadline_reminder',
      });
      expect(studentNotif).not.toBeNull();
      expect(studentNotif.title).toBe('Deadline Approaching');
      expect(studentNotif.message).toContain('Rover Telemetry Dashboard');

      // Running again on a new day or same day: reminder is not duplicated
      const res2 = await runOnce('deadlineReminders', clockNow, { key: 'reminders-2' });
      expect(res2.success).toBe(true);
      expect(res2.result.remindedCount).toBe(0);

      const count = await Notification.countDocuments({
        userId: studentUser._id,
        type: 'project.deadline_reminder',
      });
      expect(count).toBe(1);
    });
  });

  describe('3. feedbackReveal Job', () => {
    test('reveals unrevealed feedback whose revealAt has passed and closes project', async () => {
      const clockNow = new Date('2026-11-10T15:00:00.000Z');
      const eightDaysAgo = new Date(clockNow.getTime() - 8 * 24 * 60 * 60 * 1000);
      const oneDayAgo = new Date(clockNow.getTime() - 1 * 24 * 60 * 60 * 1000);

      const acceptedProject = await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Accepted',
        assignedTo: studentUser._id,
        scopeCard: {
          title: 'Computer Vision Sorter',
          summary: 'Sorting pipeline',
          deliverable: 'OpenCV pipeline',
          effortHours: 15,
        },
      });

      // Student submitted feedback 8 days ago (revealAt was 1 day ago)
      const feedback = await Feedback.create({
        projectId: acceptedProject._id,
        fromUserId: studentUser._id,
        toUserId: requesterUser._id,
        fromRole: 'student',
        ratings: { clarity: 5, responsiveness: 5, fairness: 5 },
        overall: 5.0,
        tags: ['supportive'],
        comment: 'Great project supervisor.',
        revealAt: oneDayAgo,
        revealedAt: null,
        createdAt: eightDaysAgo,
      });

      const res = await runOnce('feedbackReveal', clockNow, { key: 'feedback-1' });
      expect(res.success).toBe(true);
      expect(res.result.revealedCount).toBe(1);
      expect(res.result.projectsClosed).toBe(1);

      // Verify feedback is now revealed
      const updatedFeedback = await Feedback.findById(feedback._id);
      expect(updatedFeedback.revealedAt).not.toBeNull();

      // Verify project is now Closed
      const updatedProject = await Project.findById(acceptedProject._id);
      expect(updatedProject.status).toBe('Closed');
      expect(updatedProject.closedAt).not.toBeNull();
    });
  });

  describe('4. draftCleanup Job', () => {
    test('deletes Draft projects untouched for 60+ days, preserving active and non-draft projects', async () => {
      const clockNow = new Date('2026-11-10T00:00:00.000Z');
      const sixtyFiveDaysAgo = new Date(clockNow.getTime() - 65 * 24 * 60 * 60 * 1000);
      const twoDaysAgo = new Date(clockNow.getTime() - 2 * 24 * 60 * 60 * 1000);

      // 1. Stale draft (> 60 days untouched) -> Should be deleted
      const staleDraft = await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Draft',
        updatedAt: sixtyFiveDaysAgo,
        scopeCard: { title: 'Abandoned Draft Idea' },
      });
      // Force updatedAt to 65 days ago in Mongo
      await Project.collection.updateOne({ _id: staleDraft._id }, { $set: { updatedAt: sixtyFiveDaysAgo } });

      // 2. Fresh draft (2 days untouched) -> Should be preserved
      const freshDraft = await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Draft',
        updatedAt: twoDaysAgo,
        scopeCard: { title: 'Recent Active Draft' },
      });

      // 3. Stale Published task (> 60 days untouched) -> Should NOT be deleted
      const oldPublished = await Project.create({
        orgId: org._id,
        createdBy: requesterUser._id,
        status: 'Published',
        updatedAt: sixtyFiveDaysAgo,
        scopeCard: { title: 'Old Published Task' },
      });
      await Project.collection.updateOne({ _id: oldPublished._id }, { $set: { updatedAt: sixtyFiveDaysAgo } });

      const res = await runOnce('draftCleanup', clockNow, { key: 'cleanup-1' });
      expect(res.success).toBe(true);
      expect(res.result.deletedCount).toBe(1);

      // Verify stale draft deleted
      const findStale = await Project.findById(staleDraft._id);
      expect(findStale).toBeNull();

      // Verify fresh draft exists
      const findFresh = await Project.findById(freshDraft._id);
      expect(findFresh).not.toBeNull();

      // Verify old published task exists
      const findOldPublished = await Project.findById(oldPublished._id);
      expect(findOldPublished).not.toBeNull();
    });
  });
});
