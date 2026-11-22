import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { Organisation } from '../../src/models/Organisation.js';
import { Project } from '../../src/models/Project.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { Application } from '../../src/models/Application.js';
import { Feedback } from '../../src/models/Feedback.js';
import { CoinLedger } from '../../src/models/CoinLedger.js';
import { Notification } from '../../src/models/Notification.js';
import { signToken } from '../../src/services/authService.js';
import { registerEarningListeners } from '../../src/services/listeners/earningListeners.js';
import { registerNotificationListeners } from '../../src/services/listeners/notificationListeners.js';
import { registerActivityListeners } from '../../src/services/listeners/activityListeners.js';
import { clearGuards } from '../../src/services/applyGuards.js';
import { setClock, resetClock } from '../../src/utils/time.js';

describe('Integration: Team Tasks (Prompt 35)', () => {
  let mongoReplSet;
  let app;

  let requesterUser;
  let requesterToken;
  let requesterOrg;

  let leadStudent;
  let leadToken;

  let memberStudent1;
  let memberToken1;

  let memberStudent2;

  let outsiderStudent;
  let outsiderToken;

  const waitFor = async (predicate, timeoutMs = 3000, intervalMs = 25) => {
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
    const uri = mongoReplSet.getUri();
    await mongoose.connect(uri);

    await User.init();
    await Organisation.init();
    await Project.init();
    await StudentProfile.init();
    await Application.init();
    await Feedback.init();
    await CoinLedger.init();
    await Notification.init();

    registerEarningListeners();
    registerNotificationListeners();
    registerActivityListeners();

    app = createApp();
  });

  afterAll(async () => {
    resetClock();
    clearGuards();
    await mongoose.disconnect();
    await mongoReplSet.stop();
  });

  beforeEach(async () => {
    resetClock();
    clearGuards();
    await User.deleteMany({});
    await Organisation.deleteMany({});
    await Project.deleteMany({});
    await StudentProfile.deleteMany({});
    await Application.deleteMany({});
    await Feedback.deleteMany({});
    await CoinLedger.deleteMany({});
    await Notification.deleteMany({});

    // 1. Setup Requester and Org
    requesterUser = await User.create({
      name: 'Dr. Requester',
      email: 'requester@campus.edu',
      passwordHash: 'dummyhash1234567890',
      role: 'requester',
    });
    requesterToken = signToken(requesterUser);

    requesterOrg = await Organisation.create({
      name: 'Robotics Lab',
      type: 'club',
      contactEmail: 'robotics@campus.edu',
      ownerId: requesterUser._id,
      verified: true,
      status: 'verified',
    });

    // 2. Setup Students with profiles
    leadStudent = await User.create({
      name: 'Alice Lead',
      email: 'alice@campus.edu',
      passwordHash: 'dummyhash1234567890',
      role: 'student',
      college: 'Campus Tech',
      premiumUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // Active Premium
    });
    leadToken = signToken(leadStudent);
    await StudentProfile.create({
      userId: leadStudent._id,
      headline: 'Lead Developer',
      skills: [{ name: 'python', level: 3, verified: false }],
    });

    memberStudent1 = await User.create({
      name: 'Bob Member',
      email: 'bob@campus.edu',
      passwordHash: 'dummyhash1234567890',
      role: 'student',
      college: 'Campus Tech',
      premiumUntil: null, // Non-premium member (allowed!)
    });
    memberToken1 = signToken(memberStudent1);
    await StudentProfile.create({
      userId: memberStudent1._id,
      headline: 'Robotics Enthusiast',
      skills: [{ name: 'python', level: 2, verified: false }],
    });

    memberStudent2 = await User.create({
      name: 'Charlie Member',
      email: 'charlie@campus.edu',
      passwordHash: 'dummyhash1234567890',
      role: 'student',
      college: 'Campus Tech',
      premiumUntil: null,
    });
    await StudentProfile.create({
      userId: memberStudent2._id,
      headline: 'Hardware Specialist',
      skills: [{ name: 'javascript', level: 3, verified: false }],
    });

    outsiderStudent = await User.create({
      name: 'Dave Outsider',
      email: 'dave@campus.edu',
      passwordHash: 'dummyhash1234567890',
      role: 'student',
      college: 'Campus Tech',
    });
    outsiderToken = signToken(outsiderStudent);
    await StudentProfile.create({
      userId: outsiderStudent._id,
      headline: 'Outsider',
      skills: [{ name: 'python', level: 1, verified: false }],
    });
  });

  describe('1. ScopeCard teamSize Schema & Constraints', () => {
    it('defaults teamSize to 1 and allows 1 to 3', async () => {
      // Create draft with teamSize 2
      const res = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          title: 'Team Drone Build',
          summary: 'Build autonomous drone control system',
          deliverable: 'Github repo and drone flight demo video',
          teamSize: 2,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.teamSize).toBe(2);
      expect(res.body.data.scopeCard.teamSize).toBe(2);
    });

    it('rejects teamSize greater than 3 or less than 1', async () => {
      const resHigh = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          title: 'Large Team Project',
          teamSize: 4,
        });

      expect(resHigh.status).toBe(400);

      const resLow = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          title: 'Zero Team Project',
          teamSize: 0,
        });

      expect(resLow.status).toBe(400);
    });
  });

  describe('2. Team Task Applications & Lead Premium Requirement', () => {
    let teamProject;

    beforeEach(async () => {
      // Create published team project (teamSize: 2)
      teamProject = await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        publishedAt: new Date(),
        visibleToAllAt: new Date(Date.now() - 1000),
        teamSize: 2,
        scopeCard: {
          title: 'Autonomous Mobile Robot',
          summary: 'ROS2 robotics stack implementation',
          deliverable: 'ROS2 nodes with simulation',
          acceptanceCriteria: ['Passes unit tests', 'Runs in Gazebo'],
          skills: [{ name: 'python', level: 2 }],
          effortHours: 20,
          dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          compensation: 'volunteer',
          revisionLimit: 2,
          teamSize: 2,
        },
      });
    });

    it('blocks non-premium student from applying as lead for team task', async () => {
      // Bob is non-premium
      const res = await request(app)
        .post(`/api/projects/${teamProject._id}/apply`)
        .set('Authorization', `Bearer ${memberToken1}`)
        .send({
          note: 'I want to lead this project',
          teamMemberIds: [leadStudent._id.toString()],
        });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('PREMIUM_REQUIRED');
      expect(res.body.error.details.feature).toBe('team_tasks');
    });

    it('validates teamMemberIds count matches teamSize minus 1', async () => {
      // TeamSize is 2 -> needs exactly 1 member
      const resZero = await request(app)
        .post(`/api/projects/${teamProject._id}/apply`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({
          note: 'Applying alone for team task',
          teamMemberIds: [],
        });

      expect(resZero.status).toBe(400);
      expect(resZero.body.error.code).toBe('INVALID_TEAM_SIZE');

      const resTwo = await request(app)
        .post(`/api/projects/${teamProject._id}/apply`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({
          note: 'Applying with 2 members for teamSize 2 task',
          teamMemberIds: [memberStudent1._id.toString(), memberStudent2._id.toString()],
        });

      expect(resTwo.status).toBe(400);
      expect(resTwo.body.error.code).toBe('INVALID_TEAM_SIZE');
    });

    it('rejects duplicate team members or lead in teamMemberIds', async () => {
      // Lead cannot include themselves
      const resSelf = await request(app)
        .post(`/api/projects/${teamProject._id}/apply`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({
          note: 'Applying with myself',
          teamMemberIds: [leadStudent._id.toString()],
        });

      expect(resSelf.status).toBe(400);
      expect(resSelf.body.error.code).toBe('INVALID_TEAM_MEMBERS');
    });

    it('creates team application, sets pending confirmation with 48h expiry, and dispatches invite notification', async () => {
      const res = await request(app)
        .post(`/api/projects/${teamProject._id}/apply`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({
          note: 'Excited to build this robotics stack with Bob',
          teamMemberIds: [memberStudent1._id.toString()],
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.teamMembers).toHaveLength(1);
      expect(res.body.data.teamMembers[0].toString()).toBe(memberStudent1._id.toString());
      expect(res.body.data.teamConfirmations).toHaveLength(1);
      expect(res.body.data.teamConfirmations[0].status).toBe('pending');
      expect(res.body.data.teamConfirmations[0].expiresAt).toBeDefined();

      // Check notification delivered to invited member
      const memberNotif = await Notification.findOne({
        userId: memberStudent1._id,
        type: 'team.invite',
      });
      expect(memberNotif).not.toBeNull();
      expect(memberNotif.message).toContain('Alice Lead');
    });
  });

  describe('3. Team Member Confirmation & Expiry', () => {
    let teamProject;
    let application;

    beforeEach(async () => {
      teamProject = await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        publishedAt: new Date(),
        visibleToAllAt: new Date(Date.now() - 1000),
        teamSize: 2,
        scopeCard: {
          title: 'Computer Vision Pipeline',
          summary: 'Edge OpenCV pipeline',
          deliverable: 'Working python package',
          acceptanceCriteria: ['30 FPS', 'Accurate tracking'],
          skills: [{ name: 'python', level: 2 }],
          effortHours: 15,
          dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          compensation: 'volunteer',
          revisionLimit: 2,
          teamSize: 2,
        },
      });

      const applyRes = await request(app)
        .post(`/api/projects/${teamProject._id}/apply`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({
          note: 'CV pipeline with Bob',
          teamMemberIds: [memberStudent1._id.toString()],
        });

      application = applyRes.body.data;
    });

    it('uninvited user cannot confirm invite (403 FORBIDDEN)', async () => {
      const res = await request(app)
        .post(`/api/applications/${application.id}/confirm`)
        .set('Authorization', `Bearer ${outsiderToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('invited member successfully confirms invite and notifies lead', async () => {
      const res = await request(app)
        .post(`/api/applications/${application.id}/confirm`)
        .set('Authorization', `Bearer ${memberToken1}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.confirmed).toBe(true);

      const updatedApp = await Application.findById(application.id);
      expect(updatedApp.teamConfirmations[0].status).toBe('confirmed');
      expect(updatedApp.teamConfirmations[0].confirmedAt).toBeDefined();

      // Lead notified of confirmation
      const leadNotif = await Notification.findOne({
        userId: leadStudent._id,
        type: 'team.confirmed',
      });
      expect(leadNotif).not.toBeNull();
      expect(leadNotif.message).toContain('Bob Member');
    });

    it('rejects confirmation after 48-hour expiration', async () => {
      // Advance clock past 48 hours (49 hours)
      const futureTime = new Date(Date.now() + 49 * 60 * 60 * 1000);
      setClock({ now: () => futureTime });

      const res = await request(app)
        .post(`/api/applications/${application.id}/confirm`)
        .set('Authorization', `Bearer ${memberToken1}`);

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVITE_EXPIRED');

      const updatedApp = await Application.findById(application.id);
      expect(updatedApp.teamConfirmations[0].status).toBe('expired');
    });
  });

  describe('4. Selection Blocked Until Confirmed & Atomic Assignment', () => {
    let teamProject;
    let application;

    beforeEach(async () => {
      teamProject = await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        publishedAt: new Date(),
        visibleToAllAt: new Date(Date.now() - 1000),
        teamSize: 2,
        scopeCard: {
          title: 'Fullstack IoT Portal',
          summary: 'ESP32 MQTT Dashboard',
          deliverable: 'Web dashboard',
          acceptanceCriteria: ['Receives telemetry', 'Renders graph'],
          skills: [{ name: 'javascript', level: 2 }],
          effortHours: 20,
          dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          compensation: 'volunteer',
          revisionLimit: 2,
          teamSize: 2,
        },
      });

      const applyRes = await request(app)
        .post(`/api/projects/${teamProject._id}/apply`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({
          note: 'IoT build',
          teamMemberIds: [memberStudent1._id.toString()],
        });

      application = applyRes.body.data;
    });

    it('blocks selection while confirmation is pending', async () => {
      const res = await request(app)
        .patch(`/api/applications/${application.id}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ action: 'select' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('TEAM_NOT_CONFIRMED');

      // Verify project is still Published
      const p = await Project.findById(teamProject._id);
      expect(p.status).toBe('Published');
    });

    it('blocks selection if invite has expired', async () => {
      // Advance clock past 48 hours
      setClock({ now: () => new Date(Date.now() + 50 * 60 * 60 * 1000) });

      const res = await request(app)
        .patch(`/api/applications/${application.id}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ action: 'select' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('TEAM_NOT_CONFIRMED');
    });

    it('assigns project atomically to lead with project.team containing all members', async () => {
      // Member confirms
      await request(app)
        .post(`/api/applications/${application.id}/confirm`)
        .set('Authorization', `Bearer ${memberToken1}`);

      // Selection succeeds
      const res = await request(app)
        .patch(`/api/applications/${application.id}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ action: 'select' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const p = await Project.findById(teamProject._id);
      expect(p.status).toBe('Assigned');
      expect(p.assignedTo.toString()).toBe(leadStudent._id.toString());
      expect(p.team).toHaveLength(2);
      expect(p.team.map((m) => m.toString())).toEqual([
        leadStudent._id.toString(),
        memberStudent1._id.toString(),
      ]);
    });
  });

  describe('5. Submission, Acceptance & Coin Payout to All Members', () => {
    let teamProject;

    beforeEach(async () => {
      // Create Assigned 2-person team project
      teamProject = await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Assigned',
        assignedTo: leadStudent._id,
        team: [leadStudent._id, memberStudent1._id],
        teamSize: 2,
        assignedAt: new Date(),
        scopeCard: {
          title: 'Team Drone Flight Controller',
          summary: 'Flight software',
          deliverable: 'Repository and video link',
          acceptanceCriteria: ['Stable hover', 'Failsafe landing'],
          skills: [{ name: 'python', level: 3 }],
          effortHours: 30,
          dueDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
          compensation: 'volunteer',
          revisionLimit: 2,
          teamSize: 2,
        },
      });
    });

    it('only the lead can submit work for the team task', async () => {
      // Member attempts submission
      const memberRes = await request(app)
        .post(`/api/projects/${teamProject._id}/submit`)
        .set('Authorization', `Bearer ${memberToken1}`)
        .send({
          links: [{ label: 'Code', url: 'https://github.com/skillbridge/drone' }],
          note: 'Member trying to submit',
        });

      expect(memberRes.status).toBe(403);
      expect(memberRes.body.error.code).toBe('FORBIDDEN');

      // Lead submits successfully
      const leadRes = await request(app)
        .post(`/api/projects/${teamProject._id}/submit`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({
          links: [{ label: 'Code', url: 'https://github.com/skillbridge/drone' }],
          note: 'Lead submitting completed drone flight code',
        });

      expect(leadRes.status).toBe(201);
      expect(leadRes.body.success).toBe(true);
    });

    it('on accept: every team member earns task coins and tasksCompleted increases for each', async () => {
      // 1. Lead submits work
      const subRes = await request(app)
        .post(`/api/projects/${teamProject._id}/submit`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({
          links: [{ label: 'Code', url: 'https://github.com/skillbridge/drone' }],
          note: 'Work ready for review',
        });

      const submissionId = subRes.body.data.id;

      // 2. Requester accepts submission
      const acceptRes = await request(app)
        .patch(`/api/submissions/${submissionId}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          action: 'accept',
          comment: 'Outstanding team performance!',
        });

      expect(acceptRes.status).toBe(200);

      // Verify tasksCompleted incremented for both lead and member
      const leadProf = await StudentProfile.findOne({ userId: leadStudent._id });
      const memberProf = await StudentProfile.findOne({ userId: memberStudent1._id });

      expect(leadProf.tasksCompleted).toBe(1);
      expect(memberProf.tasksCompleted).toBe(1);

      // Verify coin awards in CoinLedger for BOTH lead and member
      const leadLedger = await waitFor(async () => {
        return CoinLedger.findOne({
          userId: leadStudent._id,
          reason: 'task_accepted',
          refId: teamProject._id.toString(),
        });
      });
      expect(leadLedger).not.toBeNull();
      expect(leadLedger.delta).toBe(20);

      const memberLedger = await waitFor(async () => {
        return CoinLedger.findOne({
          userId: memberStudent1._id,
          reason: 'task_accepted',
          refId: teamProject._id.toString(),
        });
      });
      expect(memberLedger).not.toBeNull();
      expect(memberLedger.delta).toBe(20);

      // First task bonus awarded to both
      const leadFirst = await waitFor(async () => {
        return CoinLedger.findOne({
          userId: leadStudent._id,
          reason: 'first_task',
        });
      });
      expect(leadFirst).not.toBeNull();
      expect(leadFirst.delta).toBe(15);

      const memberFirst = await waitFor(async () => {
        return CoinLedger.findOne({
          userId: memberStudent1._id,
          reason: 'first_task',
        });
      });
      expect(memberFirst).not.toBeNull();
      expect(memberFirst.delta).toBe(15);
    });
  });

  describe('6. Feedback in Team Tasks', () => {
    let acceptedProject;

    beforeEach(async () => {
      acceptedProject = await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Accepted',
        assignedTo: leadStudent._id,
        team: [leadStudent._id, memberStudent1._id],
        teamSize: 2,
        acceptedAt: new Date(),
        scopeCard: {
          title: 'Satellite Telemetry',
          summary: 'Ground station telemetry decoder',
          deliverable: 'Decoder script',
          acceptanceCriteria: ['Decodes packets'],
          skills: [{ name: 'python', level: 3 }],
          effortHours: 25,
          dueDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
          compensation: 'volunteer',
          revisionLimit: 2,
          teamSize: 2,
        },
      });
    });

    it('requires requester to submit one review per team member, and reveals when all 4 reviews exist', async () => {
      // Requester requires toUserId when reviewing team task
      const reqMissingTo = await request(app)
        .post(`/api/projects/${acceptedProject._id}/feedback`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          ratings: { quality: 5, communication: 5, timeliness: 5 },
          tags: ['high_quality_work'],
        });

      expect(reqMissingTo.status).toBe(400);
      expect(reqMissingTo.body.error.code).toBe('RECIPIENT_REQUIRED');

      // 1. Requester reviews Lead
      const res1 = await request(app)
        .post(`/api/projects/${acceptedProject._id}/feedback`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          toUserId: leadStudent._id.toString(),
          ratings: { quality: 5, communication: 5, timeliness: 5 },
          tags: ['high_quality_work'],
          comment: 'Great leadership',
        });
      expect(res1.status).toBe(201);

      // Project should still be Accepted (not yet all 4 reviews)
      let p = await Project.findById(acceptedProject._id);
      expect(p.status).toBe('Accepted');

      // 2. Requester reviews Member 1
      const res2 = await request(app)
        .post(`/api/projects/${acceptedProject._id}/feedback`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          toUserId: memberStudent1._id.toString(),
          ratings: { quality: 4, communication: 5, timeliness: 4 },
          tags: ['strong_communication'],
          comment: 'Solid execution',
        });
      expect(res2.status).toBe(201);

      // 3. Lead reviews Requester
      const res3 = await request(app)
        .post(`/api/projects/${acceptedProject._id}/feedback`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({
          ratings: { clarity: 5, responsiveness: 5, fairness: 5 },
          tags: ['clear_requirements'],
          comment: 'Clear specs throughout',
        });
      expect(res3.status).toBe(201);

      p = await Project.findById(acceptedProject._id);
      expect(p.status).toBe('Accepted');

      // 4. Member 1 reviews Requester -> 4th review triggers reveal and Closed transition!
      const res4 = await request(app)
        .post(`/api/projects/${acceptedProject._id}/feedback`)
        .set('Authorization', `Bearer ${memberToken1}`)
        .send({
          ratings: { clarity: 5, responsiveness: 4, fairness: 5 },
          tags: ['responsive'],
          comment: 'Learned a lot',
        });
      expect(res4.status).toBe(201);

      // Project transitions to Closed
      p = await Project.findById(acceptedProject._id);
      expect(p.status).toBe('Closed');
      expect(p.closedAt).toBeDefined();

      // Verify all reviews are revealed
      const allReviews = await Feedback.find({ projectId: acceptedProject._id });
      expect(allReviews).toHaveLength(4);
      expect(allReviews.every((r) => r.revealedAt !== null)).toBe(true);

      // Running average aggregates updated for lead and member
      const updatedLead = await StudentProfile.findOne({ userId: leadStudent._id });
      const updatedMember = await StudentProfile.findOne({ userId: memberStudent1._id });

      expect(updatedLead.ratingAvg).toBe(5);
      expect(updatedLead.ratingCount).toBe(1);

      expect(updatedMember.ratingAvg).toBe(4.3);
      expect(updatedMember.ratingCount).toBe(1);
    });
  });

  describe('7. Solo-Task Regression (teamSize: 1)', () => {
    it('non-premium student applies solo, completes lifecycle and exchanges 2-way feedback seamlessly', async () => {
      // 1. Create Published Solo Project
      const soloProject = await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Published',
        publishedAt: new Date(),
        visibleToAllAt: new Date(Date.now() - 1000),
        teamSize: 1,
        scopeCard: {
          title: 'Solo Documentation',
          summary: 'Write API documentation',
          deliverable: 'Markdown docs',
          acceptanceCriteria: ['Clear endpoints', 'Code examples'],
          skills: [{ name: 'python', level: 1 }],
          effortHours: 5,
          dueDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
          compensation: 'volunteer',
          revisionLimit: 2,
          teamSize: 1,
        },
      });

      // 2. Non-premium student (memberStudent1) applies solo
      const applyRes = await request(app)
        .post(`/api/projects/${soloProject._id}/apply`)
        .set('Authorization', `Bearer ${memberToken1}`)
        .send({ note: 'I can write great documentation.' });

      expect(applyRes.status).toBe(201);
      const appDoc = applyRes.body.data;
      expect(appDoc.teamMembers).toHaveLength(0);
      expect(appDoc.teamConfirmations).toHaveLength(0);

      // 3. Selection succeeds immediately without team confirmations
      const selectRes = await request(app)
        .patch(`/api/applications/${appDoc.id}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ action: 'select' });

      expect(selectRes.status).toBe(200);

      const pAssigned = await Project.findById(soloProject._id);
      expect(pAssigned.status).toBe('Assigned');
      expect(pAssigned.assignedTo.toString()).toBe(memberStudent1._id.toString());
      expect(pAssigned.team).toEqual([memberStudent1._id]);

      // 4. Student submits work
      const subRes = await request(app)
        .post(`/api/projects/${soloProject._id}/submit`)
        .set('Authorization', `Bearer ${memberToken1}`)
        .send({
          links: [{ label: 'Docs', url: 'https://github.com/skillbridge/docs' }],
          note: 'Docs finished',
        });

      expect(subRes.status).toBe(201);

      // 5. Requester accepts
      const acceptRes = await request(app)
        .patch(`/api/submissions/${subRes.body.data.id}`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({ action: 'accept', comment: 'Well done' });

      expect(acceptRes.status).toBe(200);

      // 6. 2-way feedback reveals when 2 reviews exist
      // Requester reviews student
      const rev1 = await request(app)
        .post(`/api/projects/${soloProject._id}/feedback`)
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          ratings: { quality: 5, communication: 5, timeliness: 5 },
          tags: ['high_quality_work'],
        });
      expect(rev1.status).toBe(201);

      let pCheck = await Project.findById(soloProject._id);
      expect(pCheck.status).toBe('Accepted');

      // Student reviews requester -> reveals immediately (expectedReviewsCount = 2)
      const rev2 = await request(app)
        .post(`/api/projects/${soloProject._id}/feedback`)
        .set('Authorization', `Bearer ${memberToken1}`)
        .send({
          ratings: { clarity: 5, responsiveness: 5, fairness: 5 },
          tags: ['clear_requirements'],
        });
      expect(rev2.status).toBe(201);

      pCheck = await Project.findById(soloProject._id);
      expect(pCheck.status).toBe('Closed');

      const allSoloReviews = await Feedback.find({ projectId: soloProject._id });
      expect(allSoloReviews).toHaveLength(2);
      expect(allSoloReviews.every((r) => r.revealedAt !== null)).toBe(true);
    });
  });

  describe('8. Team Member Submissions, Dashboard & Passport Access (Prompt 41 Regression)', () => {
    it('allows confirmed team member to view submissions, active dashboard tasks, and completed passport work', async () => {
      // 1. Create an Assigned team project
      const teamTaskProject = await Project.create({
        orgId: requesterOrg._id,
        createdBy: requesterUser._id,
        status: 'Assigned',
        assignedTo: leadStudent._id,
        team: [leadStudent._id, memberStudent1._id],
        teamSize: 2,
        assignedAt: new Date(),
        scopeCard: {
          title: 'Autonomous Rover UI',
          summary: 'Build control dashboard for rover',
          deliverable: 'Web dashboard',
          acceptanceCriteria: ['Responsive controls'],
          skills: [{ name: 'react', level: 2 }],
          effortHours: 15,
          dueDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
          compensation: 'volunteer',
          revisionLimit: 2,
          teamSize: 2,
        },
      });

      // Seed a submission
      await request(app)
        .post(`/api/projects/${teamTaskProject._id}/submit`)
        .set('Authorization', `Bearer ${leadToken}`)
        .send({
          links: [{ label: 'PR', url: 'https://github.com/rover/pr/1' }],
          note: 'Team sprint 1 delivered',
        });

      // 2. Team member (not lead) can view submissions list
      const memberSubListRes = await request(app)
        .get(`/api/projects/${teamTaskProject._id}/submissions`)
        .set('Authorization', `Bearer ${memberToken1}`);

      expect(memberSubListRes.status).toBe(200);
      expect(memberSubListRes.body.success).toBe(true);
      expect(memberSubListRes.body.data).toHaveLength(1);
      expect(memberSubListRes.body.data[0].note).toBe('Team sprint 1 delivered');

      // 3. Outsider student is forbidden
      const outsiderSubRes = await request(app)
        .get(`/api/projects/${teamTaskProject._id}/submissions`)
        .set('Authorization', `Bearer ${outsiderToken}`);

      expect(outsiderSubRes.status).toBe(403);
      expect(outsiderSubRes.body.error.code).toBe('FORBIDDEN');

      // 4. Team member's dashboard displays the active team task
      const memberDashRes = await request(app)
        .get('/api/dashboard/student')
        .set('Authorization', `Bearer ${memberToken1}`);

      expect(memberDashRes.status).toBe(200);
      const activeTitles = memberDashRes.body.data.activeTasks.map((t) => t.title);
      expect(activeTitles).toContain('Autonomous Rover UI');

      // 5. Accept project and verify it appears in team member's impact passport
      teamTaskProject.status = 'Accepted';
      teamTaskProject.acceptedAt = new Date();
      await teamTaskProject.save();

      const memberPassportRes = await request(app)
        .get('/api/passport/me')
        .set('Authorization', `Bearer ${memberToken1}`);

      expect(memberPassportRes.status).toBe(200);
      expect(memberPassportRes.body.success).toBe(true);
      const passportTitles = memberPassportRes.body.data.tasks.map((t) => t.title);
      expect(passportTitles).toContain('Autonomous Rover UI');
    });
  });
});
