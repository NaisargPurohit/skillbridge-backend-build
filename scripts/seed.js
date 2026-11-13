import bcrypt from 'bcrypt';
import mongoose from 'mongoose';
import { User } from '../src/models/User.js';
import { Organisation } from '../src/models/Organisation.js';
import { Project } from '../src/models/Project.js';
import { StudentProfile } from '../src/models/StudentProfile.js';
import { Application } from '../src/models/Application.js';
import { Submission } from '../src/models/Submission.js';
import { Feedback } from '../src/models/Feedback.js';
import { CoinLedger } from '../src/models/CoinLedger.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { logger } from '../src/utils/logger.js';
import { seedModerator } from './seedModerator.js';

const BCRYPT_ROUNDS = 12;
const DEFAULT_PASSWORD = 'Password123!';

/**
 * Idempotently seeds demo data with:
 * - 1 moderator
 * - 2 organisations (with verified owner requesters)
 * - 6 students (with complete profiles and initial coin balances)
 * - 12 tasks across different states (Draft, Published, Assigned, Submitted, Revision, Accepted, Closed)
 *
 * Every seeded name is strictly prefixed with [SAMPLE].
 */
export const seed = async () => {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed demo data in production (NODE_ENV=production)');
  }

  logger.info('Starting idempotent database seed...');

  // 1. Seed Moderator
  const moderator = await seedModerator();
  if (!moderator.name.startsWith('[SAMPLE]')) {
    moderator.name = '[SAMPLE] ' + moderator.name;
    await moderator.save();
  }

  const commonPasswordHash = await bcrypt.hash(DEFAULT_PASSWORD, BCRYPT_ROUNDS);

  // 2. Seed Requesters and Organisations
  const requesterDefs = [
    {
      user: {
        email: 'sample.requester1@campus.edu',
        name: '[SAMPLE] Dr. Sarah Jenkins',
        role: 'requester',
        college: '[SAMPLE] School of Computing & Robotics',
      },
      org: {
        name: '[SAMPLE] University Robotics Lab',
        type: 'department',
        description: '[SAMPLE] Departmental robotics research lab supporting student engineering prototypes.',
        contactEmail: 'sample.requester1@campus.edu',
        website: 'https://robotics.campus.edu',
      },
    },
    {
      user: {
        email: 'sample.requester2@campus.edu',
        name: '[SAMPLE] Marcus Vance',
        role: 'requester',
        college: '[SAMPLE] Environmental Studies Institute',
      },
      org: {
        name: '[SAMPLE] Green Campus Sustainability Council',
        type: 'club',
        description: '[SAMPLE] Student-led campus sustainability collective focusing on ecological action and audits.',
        contactEmail: 'sample.requester2@campus.edu',
        website: 'https://sustainability.campus.edu',
      },
    },
  ];

  const seededRequesters = [];
  const seededOrgs = [];

  for (const def of requesterDefs) {
    let reqUser = await User.findOne({ email: def.user.email });
    if (!reqUser) {
      reqUser = await User.create({
        ...def.user,
        passwordHash: commonPasswordHash,
        tokenVersion: 0,
        suspended: false,
        hidden: false,
      });
      logger.info({ email: reqUser.email }, 'Created sample requester');
    }
    seededRequesters.push(reqUser);

    let org = await Organisation.findOne({ ownerId: reqUser._id });
    if (!org) {
      org = await Organisation.create({
        ...def.org,
        ownerId: reqUser._id,
        status: 'verified',
        verifiedBy: moderator._id,
        verifiedAt: new Date(),
        ratingCount: 1,
        ratingAvg: 5.0,
      });
      logger.info({ name: org.name }, 'Created sample verified organisation');
    }
    seededOrgs.push(org);
  }

  // 3. Seed Students
  const studentDefs = [
    {
      user: {
        email: 'sample.student1@campus.edu',
        name: '[SAMPLE] Priya Sharma',
        college: '[SAMPLE] College of Engineering',
        coinBalance: 150,
      },
      profile: {
        bio: '[SAMPLE] Digital designer specializing in Figma UI kits, brand assets, and event posters.',
        weeklyHours: 12,
        skills: [
          { name: 'graphic-design', level: 3 },
          { name: 'figma', level: 3 },
          { name: 'ui-ux-design', level: 2 },
        ],
        links: [{ label: 'Portfolio', url: 'https://priya.design' }],
        ratingCount: 1,
        ratingAvg: 5.0,
        tasksCompleted: 1,
        onTimeRate: 100,
        passportVisible: true,
      },
    },
    {
      user: {
        email: 'sample.student2@campus.edu',
        name: '[SAMPLE] Rahul Verma',
        college: '[SAMPLE] School of Computing',
        coinBalance: 120,
      },
      profile: {
        bio: '[SAMPLE] Full-stack web developer passionate about React, Node.js, and telemetry dashboards.',
        weeklyHours: 15,
        skills: [
          { name: 'react', level: 4 },
          { name: 'typescript', level: 3 },
          { name: 'node-js', level: 3 },
        ],
        links: [{ label: 'GitHub', url: 'https://github.com/sample-rahul' }],
        passportVisible: true,
      },
    },
    {
      user: {
        email: 'sample.student3@campus.edu',
        name: '[SAMPLE] Ananya Patel',
        college: '[SAMPLE] School of Data Science',
        coinBalance: 135,
      },
      profile: {
        bio: '[SAMPLE] Data analysis student with expertise in Python scripting, visualization, and ML modeling.',
        weeklyHours: 10,
        skills: [
          { name: 'python', level: 3 },
          { name: 'data-analysis', level: 3 },
          { name: 'sql', level: 2 },
        ],
        links: [{ label: 'Kaggle', url: 'https://kaggle.com/sample-ananya' }],
        passportVisible: true,
      },
    },
    {
      user: {
        email: 'sample.student4@campus.edu',
        name: '[SAMPLE] Rohan Mehta',
        college: '[SAMPLE] Department of Humanities & Media',
        coinBalance: 110,
      },
      profile: {
        bio: '[SAMPLE] Creative content strategist and technical copywriter for science communications.',
        weeklyHours: 8,
        skills: [
          { name: 'copywriting', level: 4 },
          { name: 'proofreading-editing', level: 3 },
          { name: 'academic-research', level: 2 },
        ],
        links: [{ label: 'Substack', url: 'https://sample-rohan.substack.com' }],
        passportVisible: true,
      },
    },
    {
      user: {
        email: 'sample.student5@campus.edu',
        name: '[SAMPLE] Kavita Reddy',
        college: '[SAMPLE] Institute of Earth & Environmental Sciences',
        coinBalance: 110,
      },
      profile: {
        bio: '[SAMPLE] Environmental engineering student focused on carbon accounting and solar microgrids.',
        weeklyHours: 10,
        skills: [
          { name: 'carbon-footprinting', level: 3 },
          { name: 'environmental-auditing', level: 2 },
          { name: 'waste-management', level: 2 },
        ],
        links: [{ label: 'Portfolio', url: 'https://kavita.eco' }],
        passportVisible: true,
      },
    },
    {
      user: {
        email: 'sample.student6@campus.edu',
        name: '[SAMPLE] Dev Nair',
        college: '[SAMPLE] Department of Interaction Design',
        coinBalance: 140,
      },
      profile: {
        bio: '[SAMPLE] UI/UX researcher creating accessible interactive wireframes and design systems.',
        weeklyHours: 14,
        skills: [
          { name: 'ui-ux-design', level: 3 },
          { name: 'wireframing-prototyping', level: 3 },
          { name: 'design-systems', level: 2 },
        ],
        links: [{ label: 'Behance', url: 'https://behance.net/sample-dev' }],
        ratingCount: 1,
        ratingAvg: 5.0,
        tasksCompleted: 1,
        onTimeRate: 100,
        passportVisible: true,
      },
    },
  ];

  const seededStudents = [];

  for (const def of studentDefs) {
    let student = await User.findOne({ email: def.user.email });
    if (!student) {
      student = await User.create({
        ...def.user,
        role: 'student',
        passwordHash: commonPasswordHash,
        tokenVersion: 0,
        suspended: false,
        hidden: false,
      });

      // Record signup bonus in ledger
      await CoinLedger.create({
        userId: student._id,
        type: 'earn',
        delta: 100,
        reason: 'signup_bonus',
        refId: student._id.toString(),
        balanceAfter: 100,
        meta: { source: 'seed' },
      });

      logger.info({ email: student.email }, 'Created sample student');
    }
    seededStudents.push(student);

    let profile = await StudentProfile.findOne({ userId: student._id });
    if (!profile) {
      await StudentProfile.create({
        ...def.profile,
        userId: student._id,
        profileCompletedAwarded: true,
      });
      logger.info({ studentId: student._id }, 'Created sample student profile');
    }
  }

  // 4. Seed Twelve Tasks Across Different States
  // States: Draft (2), Published (3), Assigned (2), Submitted (1), Revision (1), Accepted (1), Closed (2) = 12 total
  const org1 = seededOrgs[0];
  const org2 = seededOrgs[1];
  const req1 = seededRequesters[0];
  const req2 = seededRequesters[1];

  const now = Date.now();
  const futureDueDate = (days) => new Date(now + days * 24 * 60 * 60 * 1000);
  const pastDate = (days) => new Date(now - days * 24 * 60 * 60 * 1000);

  const taskDefs = [
    // Task 1: Draft (Org 1)
    {
      title: '[SAMPLE] Sensor Telemetry Pipeline Draft',
      orgId: org1._id,
      createdBy: req1._id,
      status: 'Draft',
      summary: '[SAMPLE] Draft specification for robotic IMU and LiDAR data streaming pipeline.',
      deliverable: 'Python telemetry ingestion script and WebSocket sender.',
      criteria: ['Streams sensor packets at 50Hz', 'Includes unit tests with synthetic packet feed'],
      skills: [{ name: 'python', level: 3 }],
      effortHours: 12,
      dueDate: futureDueDate(10),
      compensation: 'volunteer',
    },
    // Task 2: Draft (Org 2)
    {
      title: '[SAMPLE] Campus Composting Audit Draft',
      orgId: org2._id,
      createdBy: req2._id,
      status: 'Draft',
      summary: '[SAMPLE] Plan waste audit methodology for dining halls across dormitories.',
      deliverable: 'Spreadsheet audit template and dining staff guidelines.',
      criteria: ['Clear data collection rubrics', 'Sample calculation worksheet included'],
      skills: [{ name: 'academic-research', level: 2 }],
      effortHours: 6,
      dueDate: futureDueDate(8),
      compensation: 'volunteer',
    },
    // Task 3: Published (Org 1 - no applicants)
    {
      title: '[SAMPLE] CAD Modeling for Drone Chassis',
      orgId: org1._id,
      createdBy: req1._id,
      status: 'Published',
      summary: '[SAMPLE] Create lightweight 3D printable quadcopter frame in Fusion 360 or STEP format.',
      deliverable: 'STEP CAD files and slicing parameters for PETG filament.',
      criteria: ['Total mass under 180 grams', 'Compatible with standard 2205 brushless motor mounts'],
      skills: [{ name: 'graphic-design', level: 2 }],
      effortHours: 10,
      dueDate: futureDueDate(14),
      compensation: 'volunteer',
      publishedAt: pastDate(2),
    },
    // Task 4: Published (Org 2 - with applicants)
    {
      title: '[SAMPLE] Native Tree Species Documentation',
      orgId: org2._id,
      createdBy: req2._id,
      status: 'Published',
      summary: '[SAMPLE] Catalog 25 campus indigenous tree species with botanical labels and GPS coordinates.',
      deliverable: 'Digital PDF catalog and CSV map dataset.',
      criteria: ['Verified botanical names and high-res foliage photos', 'Verified campus quadrant GPS tags'],
      skills: [{ name: 'data-analysis', level: 2 }, { name: 'academic-research', level: 2 }],
      effortHours: 8,
      dueDate: futureDueDate(12),
      compensation: 'volunteer',
      publishedAt: pastDate(1),
    },
    // Task 5: Published (Org 1 - with applicant)
    {
      title: '[SAMPLE] Microcontroller Firmware Update',
      orgId: org1._id,
      createdBy: req1._id,
      status: 'Published',
      summary: '[SAMPLE] Refactor ESP32 motor controller firmware to use FreeRTOS task queues.',
      deliverable: 'C++ source code with PlatformIO project file.',
      criteria: ['Zero task starvation under maximum throttle', 'Integrated watchdog timer'],
      skills: [{ name: 'node-js', level: 2 }],
      effortHours: 14,
      dueDate: futureDueDate(9),
      compensation: 'volunteer',
      publishedAt: pastDate(3),
    },
    // Task 6: Assigned (Org 1, assigned to Student 1)
    {
      title: '[SAMPLE] Autonomous Navigation Interface UI',
      orgId: org1._id,
      createdBy: req1._id,
      status: 'Assigned',
      assignedTo: seededStudents[0]._id, // Priya
      summary: '[SAMPLE] Design modern operator dashboard wireframes for waypoint mission planning.',
      deliverable: 'Figma component library and clickable desktop interactive prototype.',
      criteria: ['Dark mode map interface with high contrast', 'Real-time telemetry readout widgets'],
      skills: [{ name: 'figma', level: 3 }, { name: 'ui-ux-design', level: 3 }],
      effortHours: 15,
      dueDate: futureDueDate(7),
      compensation: 'volunteer',
      publishedAt: pastDate(5),
    },
    // Task 7: Assigned (Org 2, assigned to Student 5)
    {
      title: '[SAMPLE] Solar Panel Performance Logging',
      orgId: org2._id,
      createdBy: req2._id,
      status: 'Assigned',
      assignedTo: seededStudents[4]._id, // Kavita
      summary: '[SAMPLE] Analyze rooftop photovoltaic output dataset from Campus Center microgrid.',
      deliverable: 'Python notebook cleaning raw kWh readings and computing peak solar hours.',
      criteria: ['Removes sensor dropout nulls cleanly', 'Generates weekly generation heatmaps'],
      skills: [{ name: 'python', level: 3 }, { name: 'carbon-footprinting', level: 2 }],
      effortHours: 10,
      dueDate: futureDueDate(6),
      compensation: 'volunteer',
      publishedAt: pastDate(4),
    },
    // Task 8: Submitted (Org 1, assigned to Student 2, awaiting requester review)
    {
      title: '[SAMPLE] Web GUI for Robot Teleoperation',
      orgId: org1._id,
      createdBy: req1._id,
      status: 'Submitted',
      assignedTo: seededStudents[1]._id, // Rahul
      summary: '[SAMPLE] Implement a React frontend interface connecting to ROSBridge WebSocket.',
      deliverable: 'React + TypeScript web application with virtual joystick and video canvas.',
      criteria: ['Latency indicator under 100ms on campus LAN', 'Clean connection failure banner'],
      skills: [{ name: 'react', level: 3 }, { name: 'typescript', level: 3 }],
      effortHours: 18,
      dueDate: futureDueDate(5),
      compensation: 'volunteer',
      publishedAt: pastDate(7),
      hasSubmission: true,
      submissionLinks: [{ label: 'Frontend Repo', url: 'https://github.com/sample-rahul/robot-teleop-gui' }],
      submissionNote: '[SAMPLE] React GUI ready with virtual joystick and video feed canvas.',
    },
    // Task 9: Revision (Org 2, assigned to Student 4, revision requested)
    {
      title: '[SAMPLE] Zero-Waste Campaign Articles',
      orgId: org2._id,
      createdBy: req2._id,
      status: 'Revision',
      assignedTo: seededStudents[3]._id, // Rohan
      summary: '[SAMPLE] Write two compelling educational articles explaining campus reusable container rules.',
      deliverable: 'Two 700-word articles in Markdown with references and social blurbs.',
      criteria: ['Clear campus drop-off instructions', 'Catchy headlines aligned with campus voice'],
      skills: [{ name: 'copywriting', level: 3 }, { name: 'proofreading-editing', level: 2 }],
      effortHours: 8,
      dueDate: futureDueDate(4),
      compensation: 'volunteer',
      publishedAt: pastDate(8),
      hasSubmission: true,
      submissionLinks: [{ label: 'Google Docs Draft', url: 'https://docs.google.com/document/d/sample-zero-waste' }],
      submissionNote: '[SAMPLE] First draft of campaign articles submitted.',
      revisionComment: '[SAMPLE] Please add specific bin locations for the engineering quad and dorms.',
    },
    // Task 10: Accepted (Org 1, assigned to Student 3, work accepted, awaiting feedback)
    {
      title: '[SAMPLE] Battery Degradation Analysis',
      orgId: org1._id,
      createdBy: req1._id,
      status: 'Accepted',
      assignedTo: seededStudents[2]._id, // Ananya
      summary: '[SAMPLE] Statistical model of lithium iron phosphate battery cell cycle life.',
      deliverable: 'Jupyter notebook with capacity fade regression charts.',
      criteria: ['Quantifies R-squared degradation fit', 'Highlights outlier thermal runaways'],
      skills: [{ name: 'python', level: 3 }, { name: 'data-analysis', level: 3 }],
      effortHours: 12,
      dueDate: pastDate(1),
      acceptedAt: pastDate(1),
      compensation: 'volunteer',
      publishedAt: pastDate(10),
      hasSubmission: true,
      submissionLinks: [{ label: 'Notebook Repo', url: 'https://github.com/sample-ananya/lfp-cell-life' }],
      submissionNote: '[SAMPLE] Full degradation analysis notebook with regression charts.',
      acceptedComment: '[SAMPLE] Excellent statistical depth and clean visualizations!',
    },
    // Task 11: Closed (Org 2, assigned to Student 6, mutual feedback complete)
    {
      title: '[SAMPLE] Energy Conservation Dashboard Mockup',
      orgId: org2._id,
      createdBy: req2._id,
      status: 'Closed',
      assignedTo: seededStudents[5]._id, // Dev
      summary: '[SAMPLE] Interactive mobile mockup showcasing dormitory energy leaderboards.',
      deliverable: 'Figma interactive prototype covering onboarding, leaderboards, and rewards.',
      criteria: ['Tested for WCAG AA contrast', 'Working prototype interactions for rank navigation'],
      skills: [{ name: 'ui-ux-design', level: 3 }, { name: 'wireframing-prototyping', level: 3 }],
      effortHours: 12,
      dueDate: pastDate(5),
      acceptedAt: pastDate(4),
      closedAt: pastDate(3),
      compensation: 'volunteer',
      publishedAt: pastDate(14),
      hasSubmission: true,
      submissionLinks: [{ label: 'Figma Mockup', url: 'https://figma.com/file/sample-energy-dorm-mockup' }],
      submissionNote: '[SAMPLE] Complete WCAG AA compliant mobile prototype.',
      acceptedComment: '[SAMPLE] Perfect execution of interactive leaderboards!',
      hasFeedback: true,
    },
    // Task 12: Closed (Org 1, assigned to Student 1, completed & verified)
    {
      title: '[SAMPLE] Robotics Lab Promotional Poster',
      orgId: org1._id,
      createdBy: req1._id,
      status: 'Closed',
      assignedTo: seededStudents[0]._id, // Priya
      summary: '[SAMPLE] Create striking recruitment poster for the annual inter-collegiate robotics challenge.',
      deliverable: 'Vector PDF and high-resolution PNG poster assets with social square exports.',
      criteria: ['Adheres strictly to department logo standards', 'Accurate lab hours and entry rules'],
      skills: [{ name: 'graphic-design', level: 3 }, { name: 'figma', level: 2 }],
      effortHours: 8,
      dueDate: pastDate(6),
      acceptedAt: pastDate(5),
      closedAt: pastDate(4),
      compensation: 'volunteer',
      publishedAt: pastDate(16),
      hasSubmission: true,
      submissionLinks: [{ label: 'Poster Assets', url: 'https://figma.com/file/sample-robotics-poster-v1' }],
      submissionNote: '[SAMPLE] Final high-resolution recruitment posters and vector assets.',
      acceptedComment: '[SAMPLE] Vibrant and captivating design! Well done.',
      hasFeedback: true,
    },
  ];

  for (const def of taskDefs) {
    let project = await Project.findOne({ 'scopeCard.title': def.title });
    if (!project) {
      project = await Project.create({
        orgId: def.orgId,
        createdBy: def.createdBy,
        status: def.status,
        assignedTo: def.assignedTo || null,
        publishedAt: def.publishedAt || (def.status !== 'Draft' ? new Date() : null),
        acceptedAt: def.acceptedAt || null,
        closedAt: def.closedAt || null,
        scopeCard: {
          title: def.title,
          summary: def.summary,
          deliverable: def.deliverable,
          acceptanceCriteria: def.criteria,
          skills: def.skills,
          effortHours: def.effortHours,
          dueDate: def.dueDate,
          compensation: def.compensation,
          revisionLimit: 2,
        },
      });
      logger.info({ title: project.scopeCard.title, status: project.status }, 'Created sample project');
    }

    // Seed submissions if required
    if (def.hasSubmission) {
      const existingSub = await Submission.findOne({ projectId: project._id, revisionNo: 1 });
      if (!existingSub && def.assignedTo) {
        let subStatus = 'submitted';
        if (def.status === 'Revision') subStatus = 'revision_requested';
        if (def.status === 'Accepted' || def.status === 'Closed') subStatus = 'accepted';

        await Submission.create({
          projectId: project._id,
          studentId: def.assignedTo,
          revisionNo: 1,
          links: def.submissionLinks,
          note: def.submissionNote,
          status: subStatus,
          requesterComment: def.revisionComment || def.acceptedComment || '',
          decidedAt: def.acceptedAt || (def.status === 'Revision' ? new Date() : null),
          createdAt: pastDate(2),
        });
      }
    }

    // Seed mutual feedback for Closed projects
    if (def.hasFeedback && def.assignedTo) {
      const existingFb = await Feedback.findOne({ projectId: project._id });
      if (!existingFb) {
        const feedbackDate = pastDate(3);
        // Student feedback
        await Feedback.create({
          projectId: project._id,
          fromUserId: def.assignedTo,
          toUserId: def.createdBy,
          fromRole: 'student',
          ratings: { clarity: 5, responsiveness: 5, fairness: 5 },
          overall: 5.0,
          tags: ['clear_requirements', 'prompt_feedback'],
          comment: '[SAMPLE] Wonderful organization and very clear directions.',
          revealAt: feedbackDate,
          revealedAt: feedbackDate,
          createdAt: feedbackDate,
        });

        // Requester feedback
        await Feedback.create({
          projectId: project._id,
          fromUserId: def.createdBy,
          toUserId: def.assignedTo,
          fromRole: 'requester',
          ratings: { quality: 5, communication: 5, timeliness: 5 },
          overall: 5.0,
          tags: ['responsive', 'high_quality_work'],
          comment: '[SAMPLE] High professional standard and pleasant to work with.',
          revealAt: feedbackDate,
          revealedAt: feedbackDate,
          createdAt: feedbackDate,
        });
      }
    }

    // Seed sample applications on task 4 & 5
    if (def.title.includes('Native Tree') && def.status === 'Published') {
      const appExists = await Application.findOne({ projectId: project._id });
      if (!appExists) {
        await Application.create({
          projectId: project._id,
          studentId: seededStudents[2]._id, // Ananya
          status: 'applied',
          note: '[SAMPLE] I took campus dendrology last semester and know the quadrant maps well.',
        });
        await Application.create({
          projectId: project._id,
          studentId: seededStudents[4]._id, // Kavita
          status: 'applied',
          note: '[SAMPLE] Passionate about indigenous campus flora documentation.',
        });
      }
    }

    if (def.title.includes('Microcontroller') && def.status === 'Published') {
      const appExists = await Application.findOne({ projectId: project._id });
      if (!appExists) {
        await Application.create({
          projectId: project._id,
          studentId: seededStudents[1]._id, // Rahul
          status: 'applied',
          note: '[SAMPLE] Experienced with FreeRTOS queues and ESP-IDF.',
        });
      }
    }
  }

  logger.info('Database seeding completed successfully.');
  return {
    moderator,
    requesters: seededRequesters,
    organisations: seededOrgs,
    students: seededStudents,
  };
};

// If run directly from CLI
if (process.argv[1] && (process.argv[1].endsWith('seed.js') || process.argv[1].includes('scripts\\seed.js') || process.argv[1].includes('scripts/seed.js'))) {
  (async () => {
    try {
      if (process.env.NODE_ENV === 'production') {
        logger.error('Refusing to seed demo data in production (NODE_ENV=production)');
        process.exit(1);
      }
      await connectDB();
      await seed();
      await disconnectDB();
      process.exit(0);
    } catch (err) {
      logger.error({ err: err.message }, 'Failed to seed demo database');
      if (mongoose.connection.readyState !== 0) {
        await disconnectDB();
      }
      process.exit(1);
    }
  })();
}

export default seed;
