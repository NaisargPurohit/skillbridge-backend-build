import { jest } from '@jest/globals';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Project } from '../../src/models/Project.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { Application } from '../../src/models/Application.js';
import { signToken } from '../../src/services/authService.js';
import { eventBus, EVENTS } from '../../src/utils/events.js';
import { register, clearGuards } from '../../src/services/applyGuards.js';
import { AppError } from '../../src/utils/errors.js';

describe('Integration: Applications and Atomic Assignment', () => {
  let mongoReplSet;
  let app;

  let requesterUser;
  let requesterToken;
  let requesterOrg;

  let otherRequester;
  let otherRequesterToken;

  let studentA;
  let studentAToken;

  let studentB;
  let studentBToken;

  let publishedProject;
  let draftProject;

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    const uri = mongoReplSet.getUri();
    await mongoose.connect(uri);

    await User.init();
    await Organisation.init();
    await Project.init();
    await StudentProfile.init();
    await Application.init();

    app = createApp();
  });

  afterAll(async () => {
    clearGuards();
    await mongoose.disconnect();
    await mongoReplSet.stop();
  });

  beforeEach(async () => {
    clearGuards();
    await User.deleteMany({});
    await Organisation.deleteMany({});
    await Project.deleteMany({});
    await StudentProfile.deleteMany({});
    await Application.deleteMany({});

    // 1. Create main requester and verified organisation
    requesterUser = await User.create({
      name: 'Main Requester',
      email: 'requester@skillbridge.edu',
      passwordHash: 'dummyhash123',
      role: 'requester',
    });
    requesterToken = signToken(requesterUser);

    requesterOrg = await Organisation.create({
      ownerId: requesterUser._id,
      name: 'Robotics Club',
      type: 'club',
      status: 'verified',
      contactEmail: 'robotics@skillbridge.edu',
    });

    // 2. Create another requester and verified org
    otherRequester = await User.create({
      name: 'Other Requester',
      email: 'other.requester@skillbridge.edu',
      passwordHash: 'dummyhash123',
      role: 'requester',
    });
    otherRequesterToken = signToken(otherRequester);

    await Organisation.create({
      ownerId: otherRequester._id,
      name: 'Debate Society',
      type: 'club',
      status: 'verified',
      contactEmail: 'debate@skillbridge.edu',
    });

    // 3. Create Student A with profile
    studentA = await User.create({
      name: 'Alice Student',
      email: 'alice@student.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
    });
    studentAToken = signToken(studentA);

    await StudentProfile.create({
      userId: studentA._id,
      bio: 'Enthusiastic developer who loves robotics and building web systems.',
      skills: [
        { name: 'react', level: 4 },
        { name: 'node-js', level: 3 },
      ],
      weeklyHours: 15,
      links: [{ label: 'GitHub', url: 'https://github.com/alice' }],
    });

    // 4. Create Student B with profile
    studentB = await User.create({
      name: 'Bob Student',
      email: 'bob@student.edu',
      passwordHash: 'dummyhash123',
      role: 'student',
    });
    studentBToken = signToken(studentB);

    await StudentProfile.create({
      userId: studentB._id,
      bio: 'Passionate UI designer and React developer interested in sustainability.',
      skills: [
        { name: 'figma', level: 5 },
        { name: 'react', level: 2 },
      ],
      weeklyHours: 10,
      links: [{ label: 'Portfolio', url: 'https://bob.design' }],
    });

    // 5. Create a Published Project
    const futureDue = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    publishedProject = await Project.create({
      orgId: requesterOrg._id,
      createdBy: requesterUser._id,
      status: 'Published',
      publishedAt: new Date(),
      visibleToAllAt: new Date(),
      scopeCard: {
        title: 'Build Autonomous Robot UI',
        summary: 'Design and implement the telemetry control interface for our robot.',
        deliverable: 'Complete React repository with websocket connection.',
        acceptanceCriteria: ['Connects via telemetry', 'Displays real-time sensor charts'],
        skills: [{ name: 'react', level: 3, weight: 2 }],
        effortHours: 20,
        dueDate: futureDue,
        compensation: 'paid',
        amountInr: 5000,
        revisionLimit: 2,
        sdgTags: [9],
        isGreen: false,
      },
    });

    // 6. Create a Draft Project
    draftProject = await Project.create({
      orgId: requesterOrg._id,
      createdBy: requesterUser._id,
      status: 'Draft',
      scopeCard: {
        title: 'Draft Project Pending Scope',
        summary: 'This task is still in draft state and cannot be applied to yet.',
      },
    });
  });

  describe('1. Student Apply Flow (POST /api/projects/:id/apply)', () => {
    test('Student A applies successfully: 201 Created and emits application.created', async () => {
      const eventSpy = jest.fn();
      eventBus.on(EVENTS.APPLICATION_CREATED, eventSpy);

      const res = await request(app)
        .post(`/api/projects/${publishedProject._id}/apply`)
        .set('Authorization', `Bearer ${studentAToken}`)
        .send({
          note: 'I am great for this task and have experience with robot UI.',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('id');
      expect(res.body.data.projectId).toBe(publishedProject._id.toString());
      expect(res.body.data.studentId).toBe(studentA._id.toString());
      expect(res.body.data.status).toBe('applied');
      expect(res.body.data.boosted).toBe(false);
      expect(res.body.data.stakeCoins).toBe(0);
      expect(res.body.data.note).toBe('I am great for this task and have experience with robot UI.');

      expect(eventSpy).toHaveBeenCalledTimes(1);
      expect(eventSpy.mock.calls[0][0].studentId).toBe(studentA._id.toString());
    });

    test('Applying again returns 409 ALREADY_APPLIED', async () => {
      // First application
      await request(app)
        .post(`/api/projects/${publishedProject._id}/apply`)
        .set('Authorization', `Bearer ${studentAToken}`)
        .send({ note: 'First apply' });

      // Duplicate application
      const res = await request(app)
        .post(`/api/projects/${publishedProject._id}/apply`)
        .set('Authorization', `Bearer ${studentAToken}`)
        .send({ note: 'Second apply attempt' });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('ALREADY_APPLIED');
    });

    test('Task own requester applying returns 403 FORBIDDEN', async () => {
      const res = await request(app)
        .post(`/api/projects/${publishedProject._id}/apply`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ note: 'Requester applying to own task' });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    test('Student applying to a Draft task is blocked (400 PROJECT_NOT_PUBLISHED)', async () => {
      const res = await request(app)
        .post(`/api/projects/${draftProject._id}/apply`)
        .set('Authorization', `Bearer ${studentAToken}`)
        .send({ note: 'Applying to draft' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('PROJECT_NOT_PUBLISHED');
    });

    test('Student applying to an expired project is blocked (400 PROJECT_EXPIRED)', async () => {
      const pastDue = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const expiredProject = await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        publishedAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
        scopeCard: {
          title: 'Past Task',
          summary: 'Summary for past task',
          deliverable: 'Deliverable',
          acceptanceCriteria: ['A', 'B'],
          skills: [{ name: 'react', level: 1, weight: 1 }],
          effortHours: 10,
          dueDate: pastDue,
          compensation: 'volunteer',
        },
      });

      const res = await request(app)
        .post(`/api/projects/${expiredProject._id}/apply`)
        .set('Authorization', `Bearer ${studentAToken}`)
        .send({ note: 'Applying late' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('PROJECT_EXPIRED');
    });

    test('Student without a profile is blocked (400 PROFILE_REQUIRED)', async () => {
      const noProfileStudent = await User.create({
        name: 'Profileless Student',
        email: 'noprofile@student.edu',
        passwordHash: 'dummyhash',
        role: 'student',
      });
      const noProfileToken = signToken(noProfileStudent);

      const res = await request(app)
        .post(`/api/projects/${publishedProject._id}/apply`)
        .set('Authorization', `Bearer ${noProfileToken}`)
        .send({ note: 'Applying without profile' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('PROFILE_REQUIRED');
    });

    test('Client-sent status, boosted, or stakeCoins are ignored and sanitized', async () => {
      const res = await request(app)
        .post(`/api/projects/${publishedProject._id}/apply`)
        .set('Authorization', `Bearer ${studentAToken}`)
        .send({
          note: 'Trying to game the fields',
          status: 'selected',
          boosted: true,
          stakeCoins: 9999,
        });

      expect(res.status).toBe(201);
      expect(res.body.data.status).toBe('applied');
      expect(res.body.data.boosted).toBe(false);
      expect(res.body.data.stakeCoins).toBe(0);
    });

    test('Guards run in order and can block application creation', async () => {
      const executionOrder = [];

      register(async () => {
        executionOrder.push('guard1');
      });

      register(async () => {
        executionOrder.push('guard2');
        throw new AppError(400, 'CUSTOM_GUARD_FAILED', 'Custom guard prevented application');
      });

      const res = await request(app)
        .post(`/api/projects/${publishedProject._id}/apply`)
        .set('Authorization', `Bearer ${studentAToken}`)
        .send({ note: 'Guard test' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('CUSTOM_GUARD_FAILED');
      expect(executionOrder).toEqual(['guard1', 'guard2']);

      const appsInDb = await Application.find({ projectId: publishedProject._id });
      expect(appsInDb).toHaveLength(0);
    });
  });

  describe('2. List Applications (GET /api/projects/:id/applications)', () => {
    beforeEach(async () => {
      // Student A applies
      await request(app)
        .post(`/api/projects/${publishedProject._id}/apply`)
        .set('Authorization', `Bearer ${studentAToken}`)
        .send({ note: 'Note from Alice' });

      // Student B applies with a small delay for timestamp ordering
      await new Promise((r) => setTimeout(r, 20));
      await request(app)
        .post(`/api/projects/${publishedProject._id}/apply`)
        .set('Authorization', `Bearer ${studentBToken}`)
        .send({ note: 'Note from Bob' });
    });

    test('Requester owner lists applications and sees A and B sorted correctly', async () => {
      // Mark Bob as boosted directly in DB to verify boosted sort
      await Application.updateOne({ studentId: studentB._id }, { $set: { boosted: true } });

      const res = await request(app)
        .get(`/api/projects/${publishedProject._id}/applications`)
        .set('Authorization', `Bearer ${requesterToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data).toHaveLength(2);

      // Boosted item (Bob) comes first
      expect(res.body.data[0].studentId).toBe(studentB._id.toString());
      expect(res.body.data[0].name).toBe('Bob Student');
      expect(res.body.data[0].boosted).toBe(true);
      expect(res.body.data[0].skills.length).toBeGreaterThan(0);
      expect(res.body.data[0].note).toBe('Note from Bob');

      // Alice comes second
      expect(res.body.data[1].studentId).toBe(studentA._id.toString());
      expect(res.body.data[1].name).toBe('Alice Student');
      expect(res.body.data[1].boosted).toBe(false);
    });

    test('A student calling list applications returns 403 FORBIDDEN', async () => {
      const res = await request(app)
        .get(`/api/projects/${publishedProject._id}/applications`)
        .set('Authorization', `Bearer ${studentAToken}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    test('Another requester calling list applications returns 403 FORBIDDEN', async () => {
      const res = await request(app)
        .get(`/api/projects/${publishedProject._id}/applications`)
        .set('Authorization', `Bearer ${otherRequesterToken}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('3. Withdraw Application (DELETE /api/applications/:id)', () => {
    let appA;

    beforeEach(async () => {
      const res = await request(app)
        .post(`/api/projects/${publishedProject._id}/apply`)
        .set('Authorization', `Bearer ${studentAToken}`)
        .send({ note: 'Alice apply' });
      appA = res.body.data;
    });

    test('Applicant successfully withdraws their applied application: 200 OK and emits application.withdrawn', async () => {
      const eventSpy = jest.fn();
      eventBus.on(EVENTS.APPLICATION_WITHDRAWN, eventSpy);

      const res = await request(app)
        .delete(`/api/applications/${appA.id}`)
        .set('Authorization', `Bearer ${studentAToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('withdrawn');

      const inDb = await Application.findById(appA.id);
      expect(inDb.status).toBe('withdrawn');

      expect(eventSpy).toHaveBeenCalledTimes(1);
      expect(eventSpy.mock.calls[0][0].applicationId).toBe(appA.id);
    });

    test('Another user cannot withdraw someones application: 403 FORBIDDEN', async () => {
      const res = await request(app)
        .delete(`/api/applications/${appA.id}`)
        .set('Authorization', `Bearer ${studentBToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    test('Withdrawing an already withdrawn application returns 400 CANNOT_WITHDRAW', async () => {
      await request(app)
        .delete(`/api/applications/${appA.id}`)
        .set('Authorization', `Bearer ${studentAToken}`);

      const res2 = await request(app)
        .delete(`/api/applications/${appA.id}`)
        .set('Authorization', `Bearer ${studentAToken}`);

      expect(res2.status).toBe(400);
      expect(res2.body.error.code).toBe('CANNOT_WITHDRAW');
    });
  });

  describe('4. Application Selection & Atomic Assignment', () => {
    let appA;
    let appB;

    beforeEach(async () => {
      const resA = await request(app)
        .post(`/api/projects/${publishedProject._id}/apply`)
        .set('Authorization', `Bearer ${studentAToken}`)
        .send({ note: 'Alice application' });
      appA = resA.body.data;

      const resB = await request(app)
        .post(`/api/projects/${publishedProject._id}/apply`)
        .set('Authorization', `Bearer ${studentBToken}`)
        .send({ note: 'Bob application' });
      appB = resB.body.data;
    });

    test('Requester selects A: project becomes Assigned, A selected, B rejected with all events', async () => {
      const selectedSpy = jest.fn();
      const assignedSpy = jest.fn();
      const rejectedSpy = jest.fn();

      eventBus.on(EVENTS.APPLICATION_SELECTED, selectedSpy);
      eventBus.on(EVENTS.PROJECT_ASSIGNED, assignedSpy);
      eventBus.on(EVENTS.APPLICATION_REJECTED, rejectedSpy);

      const res = await request(app)
        .patch(`/api/applications/${appA.id}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ action: 'select' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('selected');

      // Project state
      const updatedProj = await Project.findById(publishedProject._id);
      expect(updatedProj.status).toBe('Assigned');
      expect(updatedProj.assignedTo.toString()).toBe(studentA._id.toString());
      expect(updatedProj.assignedAt).toBeTruthy();

      // Application B state
      const updatedB = await Application.findById(appB.id);
      expect(updatedB.status).toBe('rejected');

      // Verify events
      expect(selectedSpy).toHaveBeenCalledTimes(1);
      expect(selectedSpy.mock.calls[0][0].applicationId).toBe(appA.id);
      expect(selectedSpy.mock.calls[0][0].studentId).toBe(studentA._id.toString());

      expect(assignedSpy).toHaveBeenCalledTimes(1);
      expect(assignedSpy.mock.calls[0][0].projectId).toBe(publishedProject._id.toString());
      expect(assignedSpy.mock.calls[0][0].assignedTo).toBe(studentA._id.toString());

      expect(rejectedSpy).toHaveBeenCalledTimes(1);
      expect(rejectedSpy.mock.calls[0][0].applicationId).toBe(appB.id);
      expect(rejectedSpy.mock.calls[0][0].studentId).toBe(studentB._id.toString());
    });

    test('Selecting B afterwards returns 409 TASK_ALREADY_ASSIGNED', async () => {
      // Select A first
      await request(app)
        .patch(`/api/applications/${appA.id}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ action: 'select' });

      // Try to select B
      const res = await request(app)
        .patch(`/api/applications/${appB.id}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ action: 'select' });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('TASK_ALREADY_ASSIGNED');
    });

    test('Withdraw as an applicant after being selected: refused (400 CANNOT_WITHDRAW)', async () => {
      // Select A
      await request(app)
        .patch(`/api/applications/${appA.id}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ action: 'select' });

      // Alice attempts to withdraw
      const res = await request(app)
        .delete(`/api/applications/${appA.id}`)
        .set('Authorization', `Bearer ${studentAToken}`);

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('CANNOT_WITHDRAW');
    });

    test('Explicit rejection: Requester rejects an applied application', async () => {
      const rejectedSpy = jest.fn();
      eventBus.on(EVENTS.APPLICATION_REJECTED, rejectedSpy);

      const res = await request(app)
        .patch(`/api/applications/${appB.id}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ action: 'reject' });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('rejected');

      const inDb = await Application.findById(appB.id);
      expect(inDb.status).toBe('rejected');

      expect(rejectedSpy).toHaveBeenCalledTimes(1);
      expect(rejectedSpy.mock.calls[0][0].applicationId).toBe(appB.id);
    });

    test('Non-owner requester cannot patch applications (403 FORBIDDEN)', async () => {
      const res = await request(app)
        .patch(`/api/applications/${appA.id}`)
        .set('Authorization', `Bearer ${otherRequesterToken}`)
        .send({ action: 'select' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('5. Concurrency: 20 Parallel Select Calls for Different Applicants', () => {
    test('20 parallel select calls produce exactly one winner and one assigned student', async () => {
      // Create 20 unique students with profiles
      const count = 20;
      const studentUsers = [];
      const applicationIds = [];

      for (let i = 0; i < count; i++) {
        const u = await User.create({
          name: `Concurrent Student ${i}`,
          email: `concurrent.student${i}@skillbridge.edu`,
          passwordHash: 'dummyhash',
          role: 'student',
        });
        studentUsers.push(u);

        await StudentProfile.create({
          userId: u._id,
          bio: `Bio for student ${i} with sufficient length to be valid.`,
          skills: [{ name: 'react', level: 3 }],
          weeklyHours: 10,
          links: [{ label: 'GitHub', url: `https://github.com/student${i}` }],
        });

        const appDoc = await Application.create({
          projectId: publishedProject._id,
          studentId: u._id,
          note: `Application from student ${i}`,
          status: 'applied',
        });
        applicationIds.push(appDoc._id.toString());
      }

      // Fire 20 select calls simultaneously
      const results = await Promise.allSettled(
        applicationIds.map((appId) =>
          request(app)
            .patch(`/api/applications/${appId}`)
            .set('Authorization', `Bearer ${requesterToken}`)
            .send({ action: 'select' })
        )
      );

      const successful = results.filter(
        (r) => r.status === 'fulfilled' && r.value.status === 200
      );
      const conflict = results.filter(
        (r) =>
          r.status === 'fulfilled' &&
          (r.value.status === 409 || r.value.status === 400)
      );

      // Exactly ONE select must succeed!
      expect(successful).toHaveLength(1);
      expect(conflict).toHaveLength(count - 1);

      const winnerAppId = successful[0].value.body.data.id;
      const winnerDoc = await Application.findById(winnerAppId);
      expect(winnerDoc.status).toBe('selected');

      // The project must be Assigned to the single winner
      const proj = await Project.findById(publishedProject._id);
      expect(proj.status).toBe('Assigned');
      expect(proj.assignedTo.toString()).toBe(winnerDoc.studentId.toString());

      // All 19 other applications must be rejected
      const selectedApps = await Application.find({
        projectId: publishedProject._id,
        status: 'selected',
      });
      const rejectedApps = await Application.find({
        projectId: publishedProject._id,
        status: 'rejected',
      });

      expect(selectedApps).toHaveLength(1);
      expect(rejectedApps).toHaveLength(count - 1);
    });
  });
});
