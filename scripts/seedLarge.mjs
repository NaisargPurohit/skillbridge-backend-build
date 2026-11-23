import bcrypt from 'bcrypt';
import { fakerEN_IN as faker } from '@faker-js/faker';
import { User } from '../src/models/User.js';
import { StudentProfile } from '../src/models/StudentProfile.js';
import { Organisation } from '../src/models/Organisation.js';
import { Project } from '../src/models/Project.js';
import { Application } from '../src/models/Application.js';
import { Submission } from '../src/models/Submission.js';
import { Feedback } from '../src/models/Feedback.js';
import { CoinLedger } from '../src/models/CoinLedger.js';
import { ActivityDay } from '../src/models/ActivityDay.js';
import { Notification } from '../src/models/Notification.js';
import { Report } from '../src/models/Report.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { ProfileView } from '../src/models/ProfileView.js';
import { BoostUsage } from '../src/models/BoostUsage.js';
import { SavedSearch } from '../src/models/SavedSearch.js';
import { SKILLS } from '../src/config/skills.js';
import { ECONOMY } from '../src/config/economy.js';

const BCRYPT_ROUNDS = 10;
const DEMO_PASSWORD = 'Password123!';
const SAMPLE_DOMAIN = 'sample.skillbridge.test';
const SAMPLE_PREFIX = '[SAMPLE] ';

// Indian Colleges list for realistic en_IN seeding
const INDIAN_COLLEGES = [
  'Indian Institute of Technology Bombay',
  'Indian Institute of Technology Delhi',
  'Indian Institute of Technology Madras',
  'Birla Institute of Technology and Science, Pilani',
  'Delhi Technological University',
  'National Institute of Technology Karnataka, Surathkal',
  'Vellore Institute of Technology',
  'College of Engineering, Pune',
  'Jadavpur University, Kolkata',
  'PSG College of Technology, Coimbatore',
  'St. Xavier\'s College, Mumbai',
  'Loyola College, Chennai',
  'Christ University, Bengaluru',
  'Symbiosis International University, Pune',
  'SRM Institute of Science and Technology, Chennai'
];

// Popular skills head (frequent) and tail
const POPULAR_SKILLS = [
  'react', 'node-js', 'python', 'figma', 'ui-ux-design', 'sql', 'javascript', 'html-css'
];

const ORG_TYPES = ['department', 'club', 'ngo', 'other'];

/**
 * Parses CLI arguments.
 */
export function parseArgs(argv = process.argv.slice(2)) {
  const options = {
    students: 200,
    orgs: 30,
    projects: 500,
    seed: 42,
    clear: false,
    force: false,
    forceCount: 0
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--students' && argv[i + 1]) {
      options.students = parseInt(argv[++i], 10);
    } else if (arg === '--orgs' && argv[i + 1]) {
      options.orgs = parseInt(argv[++i], 10);
    } else if (arg === '--projects' && argv[i + 1]) {
      options.projects = parseInt(argv[++i], 10);
    } else if (arg === '--seed' && argv[i + 1]) {
      options.seed = parseInt(argv[++i], 10);
    } else if (arg === '--clear') {
      options.clear = true;
    } else if (arg === '--force') {
      options.force = true;
      options.forceCount++;
    }
  }

  // Count occurrences of --force in argv
  options.forceCount = argv.filter((a) => a === '--force').length;
  return options;
}

/**
 * Safely clears ONLY records that match sample markers.
 */
export async function clearSampleData() {
  const sampleEmailRegex = new RegExp(`@${SAMPLE_DOMAIN}$`, 'i');
  const sampleNameRegex = /^\[SAMPLE\]/i;

  // Find sample users
  const sampleUsers = await User.find({
    $or: [{ email: sampleEmailRegex }, { name: sampleNameRegex }]
  }).select('_id');
  const userIds = sampleUsers.map((u) => u._id);

  // Find sample orgs
  const sampleOrgs = await Organisation.find({
    $or: [{ name: sampleNameRegex }, { ownerId: { $in: userIds } }]
  }).select('_id');
  const orgIds = sampleOrgs.map((o) => o._id);

  // Find sample projects
  const sampleProjects = await Project.find({
    $or: [
      { 'scopeCard.title': sampleNameRegex },
      { orgId: { $in: orgIds } },
      { createdBy: { $in: userIds } }
    ]
  }).select('_id');
  const projectIds = sampleProjects.map((p) => p._id);

  // Delete dependent sample data
  await Application.deleteMany({
    $or: [{ studentId: { $in: userIds } }, { projectId: { $in: projectIds } }]
  });
  await Submission.deleteMany({
    $or: [{ studentId: { $in: userIds } }, { projectId: { $in: projectIds } }]
  });
  await Feedback.deleteMany({
    $or: [
      { fromUserId: { $in: userIds } },
      { toUserId: { $in: userIds } },
      { projectId: { $in: projectIds } }
    ]
  });
  await CoinLedger.deleteMany({ userId: { $in: userIds } });
  await ActivityDay.deleteMany({ userId: { $in: userIds } });
  await Notification.deleteMany({ userId: { $in: userIds } });
  await Report.deleteMany({
    $or: [{ reporterId: { $in: userIds } }, { targetId: { $in: [...userIds, ...projectIds, ...orgIds] } }]
  });
  await AuditLog.deleteMany({
    $or: [{ actorId: { $in: userIds } }, { targetId: { $in: [...userIds, ...projectIds, ...orgIds] } }]
  });
  await ProfileView.deleteMany({
    $or: [{ studentId: { $in: userIds } }, { viewerId: { $in: userIds } }]
  });
  await BoostUsage.deleteMany({ userId: { $in: userIds } });
  await SavedSearch.deleteMany({ userId: { $in: userIds } });
  await StudentProfile.deleteMany({ userId: { $in: userIds } });

  // Delete primary entities
  await Project.deleteMany({ _id: { $in: projectIds } });
  await Organisation.deleteMany({ _id: { $in: orgIds } });
  await User.deleteMany({ _id: { $in: userIds } });
}

/**
 * Large seed generator.
 */
export async function seedLarge(opts = {}) {
  const options = {
    students: 200,
    orgs: 30,
    projects: 500,
    seed: 42,
    clear: false,
    forceCount: 0,
    ...opts
  };

  // Production safety check
  if (process.env.NODE_ENV === 'production' && options.forceCount < 2) {
    throw new Error(
      'Refusing to run seed in production without passing --force twice.'
    );
  }

  // Seed faker deterministically
  faker.seed(options.seed);

  if (options.clear) {
    await clearSampleData();
  }

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, BCRYPT_ROUNDS);

  // 1. Fixed Demo Accounts (Moderator, Requester, Student)
  const demoUsers = {
    moderator: {
      name: `${SAMPLE_PREFIX}Priya Sharma (Moderator)`,
      email: `moderator@${SAMPLE_DOMAIN}`,
      role: 'moderator',
      passwordHash,
      college: 'IIT Bombay'
    },
    requester: {
      name: `${SAMPLE_PREFIX}Prof. Rajesh Kumar (Requester)`,
      email: `requester@${SAMPLE_DOMAIN}`,
      role: 'requester',
      passwordHash,
      college: 'BITS Pilani'
    },
    student: {
      name: `${SAMPLE_PREFIX}Aarav Patel (Student)`,
      email: `student@${SAMPLE_DOMAIN}`,
      role: 'student',
      passwordHash,
      college: 'DTU Delhi',
      coinBalance: 0
    }
  };

  const users = {};
  for (const [key, uData] of Object.entries(demoUsers)) {
    let u = await User.findOne({ email: uData.email });
    if (!u) {
      u = await User.create(uData);
    }
    users[key] = u;
  }

  // 2. Generate Requesters & Organisations
  const seededRequesters = [users.requester];
  const seededOrgs = [];

  // Demo org for demo requester
  let demoOrg = await Organisation.findOne({ ownerId: users.requester._id });
  if (!demoOrg) {
    demoOrg = await Organisation.create({
      ownerId: users.requester._id,
      name: `${SAMPLE_PREFIX}Centre for AI & Robotics`,
      type: 'department',
      description: `${SAMPLE_PREFIX}Academic department fostering robotics, vision systems, and edge AI micro-tasks.`,
      contactEmail: users.requester.email,
      website: 'https://cai.bits-pilani.ac.in',
      status: 'verified',
      verifiedBy: users.moderator._id,
      verifiedAt: new Date(Date.now() - 30 * 86400000),
      ratingAvg: 4.8,
      ratingCount: 12
    });
  }
  seededOrgs.push(demoOrg);

  const reqCountToGenerate = options.orgs - 1;
  for (let i = 0; i < reqCountToGenerate; i++) {
    const reqEmail = `requester.${i + 1}@${SAMPLE_DOMAIN}`;
    let reqUser = await User.findOne({ email: reqEmail });
    if (!reqUser) {
      reqUser = await User.create({
        name: `${SAMPLE_PREFIX}${faker.person.fullName()}`,
        email: reqEmail,
        role: 'requester',
        passwordHash,
        college: faker.helpers.arrayElement(INDIAN_COLLEGES)
      });
    }
    seededRequesters.push(reqUser);

    let org = await Organisation.findOne({ ownerId: reqUser._id });
    if (!org) {
      const type = faker.helpers.arrayElement(ORG_TYPES);
      const orgName = `${SAMPLE_PREFIX}${faker.company.name()} ${type === 'club' ? 'Club' : type === 'ngo' ? 'Foundation' : 'Division'}`;
      org = await Organisation.create({
        ownerId: reqUser._id,
        name: orgName,
        type,
        description: `${SAMPLE_PREFIX}${faker.company.catchPhrase()} - coordinating campus experiential projects.`,
        contactEmail: reqEmail,
        website: `https://${faker.internet.domainName()}`,
        status: 'verified',
        verifiedBy: users.moderator._id,
        verifiedAt: new Date(Date.now() - faker.number.int({ min: 5, max: 60 }) * 86400000),
        ratingAvg: faker.number.float({ min: 3.8, max: 5.0, fractionDigits: 1 }),
        ratingCount: faker.number.int({ min: 1, max: 20 })
      });
    }
    seededOrgs.push(org);
  }

  // 3. Generate Students & Profiles
  const seededStudents = [users.student];
  const studentCountToGenerate = options.students - 1;

  for (let i = 0; i < studentCountToGenerate; i++) {
    const stEmail = `student.${i + 1}@${SAMPLE_DOMAIN}`;
    let stUser = await User.findOne({ email: stEmail });
    if (!stUser) {
      stUser = await User.create({
        name: `${SAMPLE_PREFIX}${faker.person.fullName()}`,
        email: stEmail,
        role: 'student',
        passwordHash,
        college: faker.helpers.arrayElement(INDIAN_COLLEGES),
        coinBalance: 0
      });
    }
    seededStudents.push(stUser);
  }

  // Seed Profiles & initial CoinLedger for each student
  const allSkillSlugs = SKILLS.map((s) => s.slug);
  const now = Date.now();

  for (let idx = 0; idx < seededStudents.length; idx++) {
    const student = seededStudents[idx];
    let profile = await StudentProfile.findOne({ userId: student._id });
    if (!profile) {
      // Skewed skills selection: 2 from popular, 1-3 from long tail
      const studentSkills = [];
      const numSkills = faker.number.int({ min: 3, max: 7 });
      const popCount = Math.min(2, numSkills);
      const pickedPop = faker.helpers.arrayElements(POPULAR_SKILLS, popCount);
      for (const pSkill of pickedPop) {
        studentSkills.push({
          name: pSkill,
          level: faker.helpers.weightedArrayElement([
            { weight: 15, value: 1 },
            { weight: 45, value: 2 },
            { weight: 30, value: 3 },
            { weight: 8, value: 4 },
            { weight: 2, value: 5 }
          ])
        });
      }
      const remainCount = numSkills - popCount;
      const pickedTail = faker.helpers.arrayElements(
        allSkillSlugs.filter((s) => !pickedPop.includes(s)),
        remainCount
      );
      for (const tSkill of pickedTail) {
        studentSkills.push({
          name: tSkill,
          level: faker.helpers.weightedArrayElement([
            { weight: 20, value: 1 },
            { weight: 50, value: 2 },
            { weight: 25, value: 3 },
            { weight: 5, value: 4 }
          ])
        });
      }

      profile = await StudentProfile.create({
        userId: student._id,
        bio: `${SAMPLE_PREFIX}Enthusiastic engineering student skilled in ${studentSkills.map((s) => s.name).slice(0, 3).join(', ')}.`,
        skills: studentSkills,
        interests: faker.helpers.arrayElements(['AI', 'Web Dev', 'Robotics', 'Design', 'Data'], 2),
        sdgInterests: faker.helpers.arrayElements([4, 7, 9, 11, 13], 2),
        weeklyHours: faker.helpers.arrayElement([8, 10, 15, 20]),
        links: [{ label: 'GitHub', url: `https://github.com/${student.email.split('@')[0]}` }],
        passportVisible: true,
        profileCompletedAwarded: true,
        ratingAvg: 4.5,
        ratingCount: 2,
        onTimeRate: 100,
        tasksCompleted: 2
      });
    }

    // Ledger entries for student: Signup bonus (100) + Profile complete (10)
    let currentBalance = 0;
    const existingLedger = await CoinLedger.find({ userId: student._id });
    if (existingLedger.length === 0) {
      // 1. Signup bonus
      currentBalance += ECONOMY.SIGNUP_BONUS;
      await CoinLedger.create({
        userId: student._id,
        delta: ECONOMY.SIGNUP_BONUS,
        type: 'earn',
        reason: 'signup_bonus',
        refId: student._id.toString(),
        balanceAfter: currentBalance,
        createdAt: new Date(now - 40 * 86400000)
      });

      // 2. Profile complete bonus
      currentBalance += ECONOMY.PROFILE_COMPLETE;
      await CoinLedger.create({
        userId: student._id,
        delta: ECONOMY.PROFILE_COMPLETE,
        type: 'earn',
        reason: 'profile_complete',
        refId: student._id.toString(),
        balanceAfter: currentBalance,
        createdAt: new Date(now - 39 * 86400000)
      });

      // 3. Premium pass purchase for ~15% of students
      const isPremium = idx % 7 === 0;
      if (isPremium && currentBalance >= ECONOMY.PREMIUM_PASS_7_DAYS_COST) {
        currentBalance -= ECONOMY.PREMIUM_PASS_7_DAYS_COST;
        await CoinLedger.create({
          userId: student._id,
          delta: -ECONOMY.PREMIUM_PASS_7_DAYS_COST,
          type: 'spend',
          reason: 'premium_pass',
          refId: `7d_${student._id}_pass`,
          balanceAfter: currentBalance,
          createdAt: new Date(now - 5 * 86400000)
        });
        student.premiumUntil = new Date(now + 2 * 86400000);
      }

      student.coinBalance = currentBalance;
      await student.save();
    }
  }

  // 4. Project State Distributions:
  // Draft: 5%, Published: 40%, Assigned: 12%, Submitted: 8%, Revision: 5%, Accepted: 10%, Closed: 20%
  const totalProjects = options.projects;
  const stateCounts = {
    Draft: Math.round(totalProjects * 0.05),
    Published: Math.round(totalProjects * 0.40),
    Assigned: Math.round(totalProjects * 0.12),
    Submitted: Math.round(totalProjects * 0.08),
    Revision: Math.round(totalProjects * 0.05),
    Accepted: Math.round(totalProjects * 0.10),
    Closed: 0 // Will take the remainder to sum to totalProjects
  };
  const allocated = Object.values(stateCounts).reduce((a, b) => a + b, 0);
  stateCounts.Closed = totalProjects - allocated;

  const projectStates = [];
  for (const [st, count] of Object.entries(stateCounts)) {
    for (let c = 0; c < count; c++) {
      projectStates.push(st);
    }
  }

  // Shuffle project states deterministically
  const shuffledStates = faker.helpers.shuffle(projectStates);

  // Template titles
  const PROJECT_TITLES = [
    'Design Clean Mobile Onboarding Flow',
    'Develop Express REST API for Library Inventory',
    'Perform Energy Efficiency Audit for Physics Lab',
    'Create Interactive Data Visualisation for Campus Bus Routes',
    'Build Responsive Student Society Showcase Page',
    'Draft Sustainability Action Plan Report',
    'Implement Sentiment Analysis on Student Feedback',
    'Optimize Image Assets and Web Vitals for College Portal',
    'Design High-Fidelity Posters for Campus Cleanliness Drive',
    'Automate Attendance Spreadsheet Reconciliation via Python'
  ];

  const seededProjects = [];

  for (let i = 0; i < totalProjects; i++) {
    const pStatus = shuffledStates[i];
    const org = seededOrgs[i % seededOrgs.length];
    const requester = seededRequesters.find((r) => r._id.equals(org.ownerId)) || seededRequesters[0];
    const assignedStudent = seededStudents[(i + 1) % seededStudents.length];

    const isPaid = i % 4 === 0; // ~25% Paid
    const isGreen = i % 5 === 0; // ~20% Green
    const effortHours = faker.helpers.arrayElement([4, 6, 8, 10, 12, 16]);
    const requiredSkills = faker.helpers.arrayElements(POPULAR_SKILLS, faker.number.int({ min: 1, max: 3 }))
      .map((s) => ({ name: s, level: faker.number.int({ min: 1, max: 3 }) }));

    const baseTitle = faker.helpers.arrayElement(PROJECT_TITLES);
    const title = `${SAMPLE_PREFIX}${baseTitle} #${i + 1}`;

    const publishedAt = pStatus !== 'Draft' ? new Date(now - faker.number.int({ min: 5, max: 40 }) * 86400000) : null;
    const dueDate = pStatus === 'Accepted' || pStatus === 'Closed'
      ? new Date(now - faker.number.int({ min: 1, max: 10 }) * 86400000)
      : new Date(now + faker.number.int({ min: 3, max: 20 }) * 86400000);

    const projectDoc = {
      orgId: org._id,
      createdBy: requester._id,
      status: pStatus,
      publishedAt,
      visibleToAllAt: publishedAt,
      assignedTo: ['Assigned', 'Submitted', 'Revision', 'Accepted', 'Closed'].includes(pStatus)
        ? assignedStudent._id
        : null,
      assignedAt: ['Assigned', 'Submitted', 'Revision', 'Accepted', 'Closed'].includes(pStatus)
        ? new Date(now - 15 * 86400000)
        : null,
      acceptedAt: ['Accepted', 'Closed'].includes(pStatus)
        ? new Date(now - 3 * 86400000)
        : null,
      closedAt: pStatus === 'Closed' ? new Date(now - 1 * 86400000) : null,
      scopeCard: {
        title,
        summary: `${SAMPLE_PREFIX}Deliver fixed-scope milestone for ${org.name}. Includes quality verification.`,
        deliverable: 'Tested code, Figma prototype or PDF technical report.',
        acceptanceCriteria: ['All functional specifications met', 'Passes review inspection'],
        skills: requiredSkills,
        effortHours,
        dueDate,
        compensation: isPaid ? 'paid' : 'volunteer',
        amountInr: isPaid ? 2500 : null,
        revisionLimit: 2,
        sdgTags: isGreen ? [11, 12, 13] : [4, 9],
        isGreen,
        teamSize: 1
      }
    };

    let project = await Project.findOne({ 'scopeCard.title': title });
    if (!project) {
      project = await Project.create(projectDoc);
    }
    seededProjects.push(project);

    // 5. Generate Related Application(s) for the Project
    if (['Assigned', 'Submitted', 'Revision', 'Accepted', 'Closed'].includes(pStatus)) {
      // The selected application belonging to assignedStudent
      let selectedApp = await Application.findOne({
        projectId: project._id,
        studentId: assignedStudent._id
      });
      if (!selectedApp) {
        selectedApp = await Application.create({
          projectId: project._id,
          studentId: assignedStudent._id,
          note: `${SAMPLE_PREFIX}I have strong background in the required skills and can complete this ahead of time.`,
          status: 'selected',
          boosted: i % 10 === 0,
          stakeCoins: isPaid ? ECONOMY.PAID_WORK_STAKE : 0,
          createdAt: new Date(now - 20 * 86400000)
        });
      }

      // If Paid task, hold stake and release if accepted
      if (isPaid && selectedApp) {
        const holdRef = `hold_${project._id}_${assignedStudent._id}`;
        const existingHold = await CoinLedger.findOne({ userId: assignedStudent._id, refId: holdRef });
        if (!existingHold && assignedStudent.coinBalance >= ECONOMY.PAID_WORK_STAKE) {
          assignedStudent.coinBalance -= ECONOMY.PAID_WORK_STAKE;
          await CoinLedger.create({
            userId: assignedStudent._id,
            delta: -ECONOMY.PAID_WORK_STAKE,
            type: 'hold',
            reason: 'paid_work_stake',
            refId: holdRef,
            balanceAfter: assignedStudent.coinBalance,
            createdAt: new Date(now - 20 * 86400000)
          });
          if (['Accepted', 'Closed'].includes(pStatus)) {
            assignedStudent.coinBalance += ECONOMY.PAID_WORK_STAKE;
            await CoinLedger.create({
              userId: assignedStudent._id,
              delta: ECONOMY.PAID_WORK_STAKE,
              type: 'release',
              reason: 'stake_release',
              refId: `release_${project._id}_${assignedStudent._id}`,
              balanceAfter: assignedStudent.coinBalance,
              createdAt: new Date(now - 3 * 86400000)
            });
          }
          await assignedStudent.save();
        }
      }

      // Add 1-2 rejected applications for realistic competition
      const competitor = seededStudents[(i + 2) % seededStudents.length];
      if (!competitor._id.equals(assignedStudent._id)) {
        const compApp = await Application.findOne({
          projectId: project._id,
          studentId: competitor._id
        });
        if (!compApp) {
          await Application.create({
            projectId: project._id,
            studentId: competitor._id,
            note: `${SAMPLE_PREFIX}Interested in working on this project.`,
            status: 'rejected',
            boosted: false,
            stakeCoins: 0,
            createdAt: new Date(now - 21 * 86400000)
          });
        }
      }
    } else if (pStatus === 'Published') {
      // 0 to 3 applied applicants
      const applicantCount = i % 4;
      for (let a = 0; a < applicantCount; a++) {
        const appStudent = seededStudents[(i + a + 3) % seededStudents.length];
        const existingApp = await Application.findOne({
          projectId: project._id,
          studentId: appStudent._id
        });
        if (!existingApp) {
          await Application.create({
            projectId: project._id,
            studentId: appStudent._id,
            note: `${SAMPLE_PREFIX}Applying for this task.`,
            status: 'applied',
            boosted: a === 0 && i % 3 === 0,
            stakeCoins: isPaid ? ECONOMY.PAID_WORK_STAKE : 0,
            createdAt: new Date(now - 2 * 86400000)
          });
        }
      }
    }

    // 6. Submissions for Submitted, Revision, Accepted, Closed
    if (['Submitted', 'Revision', 'Accepted', 'Closed'].includes(pStatus)) {
      let sub1 = await Submission.findOne({ projectId: project._id, revisionNo: 1 });
      if (!sub1) {
        const isLate = i % 8 === 0;
        sub1 = await Submission.create({
          projectId: project._id,
          studentId: assignedStudent._id,
          revisionNo: 1,
          links: [{ label: 'Work Deliverable Repository', url: 'https://github.com/sample/work-deliverable-v1' }],
          note: `${SAMPLE_PREFIX}Initial work deliverable attached for review.`,
          isLate,
          status: pStatus === 'Revision' ? 'revision_requested' : ['Accepted', 'Closed'].includes(pStatus) ? 'accepted' : 'submitted',
          requesterComment: pStatus === 'Revision' ? `${SAMPLE_PREFIX}Please add automated unit tests and polish styling.` : null,
          createdAt: new Date(now - 8 * 86400000),
          decidedAt: ['Accepted', 'Closed', 'Revision'].includes(pStatus) ? new Date(now - 6 * 86400000) : null
        });
      }

      if (['Accepted', 'Closed'].includes(pStatus)) {
        // Task reward coin payout to student
        const taskRewardRef = project._id.toString();
        const existingReward = await CoinLedger.findOne({ userId: assignedStudent._id, refId: taskRewardRef, reason: 'task_accepted' });
        if (!existingReward) {
          assignedStudent.coinBalance += ECONOMY.ACCEPTED_TASK;
          await CoinLedger.create({
            userId: assignedStudent._id,
            delta: ECONOMY.ACCEPTED_TASK,
            type: 'earn',
            reason: 'task_accepted',
            refId: taskRewardRef,
            balanceAfter: assignedStudent.coinBalance,
            createdAt: new Date(now - 3 * 86400000)
          });
          await assignedStudent.save();
        }
      }
    }

    // 7. Feedback for Closed Projects (Both Reviews Revealed)
    if (pStatus === 'Closed') {
      const fbKey = { projectId: project._id, fromUserId: assignedStudent._id, toUserId: requester._id };
      let fbStudent = await Feedback.findOne(fbKey);
      if (!fbStudent) {
        fbStudent = await Feedback.create({
          projectId: project._id,
          fromUserId: assignedStudent._id,
          toUserId: requester._id,
          fromRole: 'student',
          ratings: { clarity: 5, responsiveness: 4, fairness: 5 },
          overall: 4.7,
          tags: ['clear_requirements', 'responsive'],
          comment: `${SAMPLE_PREFIX}Great mentorship and clear scope definition.`,
          revealAt: new Date(now - 5 * 86400000),
          revealedAt: new Date(now - 4 * 86400000)
        });
      }

      const fbReqKey = { projectId: project._id, fromUserId: requester._id, toUserId: assignedStudent._id };
      let fbRequester = await Feedback.findOne(fbReqKey);
      if (!fbRequester) {
        fbRequester = await Feedback.create({
          projectId: project._id,
          fromUserId: requester._id,
          toUserId: assignedStudent._id,
          fromRole: 'requester',
          ratings: { quality: 5, communication: 5, timeliness: 4 },
          overall: 4.7,
          tags: ['high_quality_work', 'quick_delivery'],
          comment: `${SAMPLE_PREFIX}Excellent delivery and clean code quality!`,
          revealAt: new Date(now - 5 * 86400000),
          revealedAt: new Date(now - 4 * 86400000)
        });
      }
    }
  }

  // 8. Realistic ActivityDay Streaks & Notifications
  for (let idx = 0; idx < Math.min(seededStudents.length, 50); idx++) {
    const student = seededStudents[idx];
    const streakLength = idx < 5 ? 30 : idx < 20 ? 12 : 4;
    for (let dayOffset = 0; dayOffset < streakLength; dayOffset++) {
      const d = new Date(now - dayOffset * 86400000);
      const dateStr = d.toISOString().slice(0, 10);
      const exists = await ActivityDay.findOne({ userId: student._id, date: dateStr });
      if (!exists) {
        await ActivityDay.create({
          userId: student._id,
          date: dateStr,
          actions: ['application', 'submission'],
          count: 2,
          freezeUsed: false
        });
      }
    }

    // A few notifications
    const notifCount = await Notification.countDocuments({ userId: student._id });
    if (notifCount === 0) {
      await Notification.create({
        userId: student._id,
        type: 'system',
        title: `${SAMPLE_PREFIX}Welcome to SkillBridge!`,
        message: `${SAMPLE_PREFIX}Your student profile is active. Browse verified micro-tasks.`,
        createdAt: new Date(now - 10 * 86400000)
      });
    }
  }

  // 9. Profile Views & Saved Searches
  for (let idx = 0; idx < Math.min(seededStudents.length, 30); idx++) {
    const student = seededStudents[idx];
    const org = seededOrgs[idx % seededOrgs.length];
    const pvExists = await ProfileView.findOne({
      studentId: student._id,
      viewerOrgId: org._id
    });
    if (!pvExists) {
      await ProfileView.create({
        studentId: student._id,
        viewerId: org.ownerId,
        viewerOrgId: org._id,
        viewerOrgName: org.name,
        source: 'search',
        day: new Date().toISOString().slice(0, 10),
        viewedAt: new Date()
      });
    }

    const ssExists = await SavedSearch.findOne({ userId: student._id });
    if (!ssExists) {
      await SavedSearch.create({
        userId: student._id,
        name: `${SAMPLE_PREFIX}Web & AI Tasks`,
        filters: { skills: ['react', 'python'], isGreen: false },
        alertsEnabled: true
      });
    }
  }

  // 10. Audit Logs & Reports
  const reportCount = await Report.countDocuments();
  if (reportCount === 0 && seededProjects.length > 0) {
    await Report.create({
      reporterId: seededStudents[0]._id,
      targetType: 'project',
      targetId: seededProjects[0]._id,
      reason: 'spam',
      details: `${SAMPLE_PREFIX}Testing flag report submission.`,
      status: 'open'
    });
  }

  const auditCount = await AuditLog.countDocuments();
  if (auditCount === 0) {
    await AuditLog.create({
      actorId: users.moderator._id,
      action: 'verify_org',
      targetType: 'organisation',
      targetId: seededOrgs[0]._id,
      reason: `${SAMPLE_PREFIX}Verified university department documentation.`,
      meta: { orgName: seededOrgs[0].name }
    });
  }

  // Summary counts per collection
  const summary = {
    users: await User.countDocuments(),
    studentProfiles: await StudentProfile.countDocuments(),
    organisations: await Organisation.countDocuments(),
    projects: await Project.countDocuments(),
    applications: await Application.countDocuments(),
    submissions: await Submission.countDocuments(),
    feedback: await Feedback.countDocuments(),
    coinLedger: await CoinLedger.countDocuments(),
    activityDays: await ActivityDay.countDocuments(),
    notifications: await Notification.countDocuments(),
    profileViews: await ProfileView.countDocuments(),
    savedSearches: await SavedSearch.countDocuments(),
    reports: await Report.countDocuments(),
    auditLogs: await AuditLog.countDocuments()
  };

  return { summary, demoUsers: users };
}

// Direct CLI execution
import { pathToFileURL } from 'url';
const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  const { connectDB, disconnectDB } = await import('../src/config/db.js');
  const args = parseArgs(process.argv.slice(2));

  try {
    await connectDB();
    console.log('================================================================================');
    console.log('                 SKILLBRIDGE LARGE SEED GENERATOR (npm run seed:large)          ');
    console.log('================================================================================');
    console.log(`Target: ${args.students} students, ${args.orgs} orgs, ${args.projects} projects | Seed: ${args.seed}`);

    const { summary } = await seedLarge(args);
    console.log('--------------------------------------------------------------------------------');
    console.log('Collection Counts:');
    console.table(summary);
    console.log('--------------------------------------------------------------------------------');
    console.log('Large seed completed successfully.');
    await disconnectDB();
    process.exit(0);
  } catch (err) {
    console.error('Seed generator failed:', err);
    await disconnectDB().catch(() => {});
    process.exit(1);
  }
}
