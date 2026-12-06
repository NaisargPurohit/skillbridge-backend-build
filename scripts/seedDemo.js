import bcrypt from 'bcrypt';
import crypto from 'crypto';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { pathToFileURL } from 'url';
import { User } from '../src/models/User.js';
import { Organisation } from '../src/models/Organisation.js';
import { Project } from '../src/models/Project.js';
import { strictPublishSchema } from '../src/validators/projectValidators.js';

export const DEMO_DOMAIN = 'example.invalid';
const BCRYPT_ROUNDS = 12;

export const DEMO_REQUESTER_DEFS = Object.freeze([
  {
    key: 'green-campus',
    user: {
      email: `demo.green-campus@${DEMO_DOMAIN}`,
      name: '[Demo] Green Campus Coordinator',
      role: 'requester',
      college: 'Sample Campus (Demo)',
    },
    org: {
      name: 'Sample: Green Campus Cell (demo)',
      type: 'club',
      description:
        '[Demo] Sample campus sustainability collective posting synthetic green micro-tasks for demonstration.',
      contactEmail: `demo.green-campus@${DEMO_DOMAIN}`,
      website: `https://green-campus.${DEMO_DOMAIN}`,
    },
  },
  {
    key: 'civic-data',
    user: {
      email: `demo.civic-data@${DEMO_DOMAIN}`,
      name: '[Demo] Civic Data Coordinator',
      role: 'requester',
      college: 'Sample Campus (Demo)',
    },
    org: {
      name: 'Sample: Civic Data Lab (demo)',
      type: 'department',
      description:
        '[Demo] Sample academic data lab posting synthetic web, research, and analytics micro-tasks.',
      contactEmail: `demo.civic-data@${DEMO_DOMAIN}`,
      website: `https://civic-data.${DEMO_DOMAIN}`,
    },
  },
  {
    key: 'design-collective',
    user: {
      email: `demo.design-collective@${DEMO_DOMAIN}`,
      name: '[Demo] Design Collective Coordinator',
      role: 'requester',
      college: 'Sample Campus (Demo)',
    },
    org: {
      name: 'Sample: Community Design Collective (demo)',
      type: 'ngo',
      description:
        '[Demo] Sample community design group posting synthetic UI/UX, writing, and media micro-tasks.',
      contactEmail: `demo.design-collective@${DEMO_DOMAIN}`,
      website: `https://design-collective.${DEMO_DOMAIN}`,
    },
  },
]);

export const DEMO_TASK_DEFS = Object.freeze([
  // --- Org 1: Sample: Green Campus Cell (demo) (5 tasks) ---
  {
    orgKey: 'green-campus',
    title: '[Demo] Campus Waste Bin Mapping Survey',
    summary:
      '[Demo] Synthetic task: design a short student survey and map recycling vs. general waste bin coverage across campus walkways.',
    deliverable: 'CSV summary of bin locations and a 2-page survey findings brief (PDF).',
    acceptanceCriteria: [
      'Includes at least 30 synthetic or sample zone entries',
      'Separates dry, wet, and e-waste categories clearly',
    ],
    skills: [
      { name: 'waste-management', level: 2, weight: 2 },
      { name: 'survey-design', level: 2, weight: 1 },
    ],
    effortHours: 6,
    dueDaysAhead: 30,
    compensation: 'volunteer',
    amountInr: null,
    revisionLimit: 2,
    sdgTags: [11, 12],
    isGreen: true,
    supervisorNote: 'Sample demo task; no real campus data required.',
  },
  {
    orgKey: 'green-campus',
    title: '[Demo] Hostel Energy Saving Checklist Infographic',
    summary:
      '[Demo] Synthetic task: create an accessible A3 poster and social square graphic summarizing simple dorm electricity-saving habits.',
    deliverable: 'Print-ready PDF poster and 1080x1080 PNG graphic.',
    acceptanceCriteria: [
      'Meets WCAG AA text contrast for headings and body',
      'Uses clear, jargon-free bullet points for students',
    ],
    skills: [
      { name: 'graphic-design', level: 2, weight: 2 },
      { name: 'accessibility-design', level: 2, weight: 1 },
    ],
    effortHours: 5,
    dueDaysAhead: 33,
    compensation: 'volunteer',
    amountInr: null,
    revisionLimit: 2,
    sdgTags: [7, 13],
    isGreen: true,
    supervisorNote: 'Sample demo task for visual sustainability outreach.',
  },
  {
    orgKey: 'green-campus',
    title: '[Demo] Solar Microgrid Output Spreadsheet Model',
    summary:
      '[Demo] Synthetic task: build a clean spreadsheet template to track hourly rooftop solar generation and estimate monthly carbon offset.',
    deliverable: 'Structured XLSX workbook with formulas and summary chart.',
    acceptanceCriteria: [
      'Includes automated daily and monthly kWh rollups',
      'Documents emission factor assumptions in a separate tab',
    ],
    skills: [
      { name: 'carbon-footprinting', level: 3, weight: 2 },
      { name: 'excel-spreadsheets', level: 2, weight: 1 },
    ],
    effortHours: 10,
    dueDaysAhead: 38,
    compensation: 'paid',
    amountInr: 800,
    revisionLimit: 2,
    sdgTags: [7, 13],
    isGreen: true,
    supervisorNote: 'Sample paid demo task (30 SkillCoin stake applies on application; SkillCoins are virtual points).',
  },
  {
    orgKey: 'green-campus',
    title: '[Demo] Circular Stationery Swap Guide Copywriting',
    summary:
      '[Demo] Synthetic task: draft clear onboarding copy and FAQ entries for a semester-end textbook and stationery reuse drive.',
    deliverable: 'Markdown guide (600-800 words) with 5 FAQ items.',
    acceptanceCriteria: [
      'Covers drop-off, condition check, and pickup steps',
      'Tone is welcoming and concise for first-year students',
    ],
    skills: [
      { name: 'circular-economy', level: 2, weight: 1 },
      { name: 'copywriting', level: 2, weight: 2 },
    ],
    effortHours: 4,
    dueDaysAhead: 42,
    compensation: 'volunteer',
    amountInr: null,
    revisionLimit: 1,
    sdgTags: [12],
    isGreen: true,
    supervisorNote: 'Sample demo writing task.',
  },
  {
    orgKey: 'green-campus',
    title: '[Demo] Campus Water Audit Dashboard Prototype',
    summary:
      '[Demo] Synthetic task: build a lightweight interactive web view displaying sample monthly water usage across three synthetic campus blocks.',
    deliverable: 'Responsive HTML/CSS/JS static page or React component with sample JSON.',
    acceptanceCriteria: [
      'Displays per-block trend chart and filter by month',
      'Works cleanly on mobile and desktop viewports',
    ],
    skills: [
      { name: 'react', level: 3, weight: 2 },
      { name: 'environmental-auditing', level: 2, weight: 1 },
    ],
    effortHours: 14,
    dueDaysAhead: 50,
    compensation: 'paid',
    amountInr: 1200,
    revisionLimit: 2,
    sdgTags: [6, 11],
    isGreen: true,
    supervisorNote: 'Sample paid demo task (30 SkillCoin stake applies on application).',
  },

  // --- Org 2: Sample: Civic Data Lab (demo) (5 tasks) ---
  {
    orgKey: 'civic-data',
    title: '[Demo] Public Transit Schedule Data Cleaning Script',
    summary:
      '[Demo] Synthetic task: write a Python script that normalizes sample bus stop timestamps, removes duplicate rows, and exports a clean CSV.',
    deliverable: 'Python script with requirements.txt and sample output CSV.',
    acceptanceCriteria: [
      'Handles missing timestamps without crashing',
      'Includes a short README with usage instructions',
    ],
    skills: [
      { name: 'python', level: 3, weight: 2 },
      { name: 'data-analysis', level: 2, weight: 1 },
    ],
    effortHours: 8,
    dueDaysAhead: 32,
    compensation: 'paid',
    amountInr: 900,
    revisionLimit: 2,
    sdgTags: [9, 11],
    isGreen: false,
    supervisorNote: 'Sample paid demo task (30 SkillCoin stake applies on application).',
  },
  {
    orgKey: 'civic-data',
    title: '[Demo] Library Study Space Occupancy SQL Queries',
    summary:
      '[Demo] Synthetic task: author SQL queries over a provided sample schema to compute peak study hours and weekly seat utilization.',
    deliverable: 'Annotated .sql file with 6 analytical queries and sample output table.',
    acceptanceCriteria: [
      'Uses standard ANSI SQL aggregations and window functions',
      'Includes brief comments explaining each metric',
    ],
    skills: [
      { name: 'sql', level: 3, weight: 2 },
      { name: 'quantitative-analysis', level: 2, weight: 1 },
    ],
    effortHours: 6,
    dueDaysAhead: 36,
    compensation: 'volunteer',
    amountInr: null,
    revisionLimit: 2,
    sdgTags: [4, 9],
    isGreen: false,
    supervisorNote: 'Sample demo data task.',
  },
  {
    orgKey: 'civic-data',
    title: '[Demo] Open Data Portal REST API Documentation',
    summary:
      '[Demo] Synthetic task: write developer-friendly API reference docs for three sample read-only civic endpoints with curl examples.',
    deliverable: 'OpenAPI-aligned Markdown documentation file.',
    acceptanceCriteria: [
      'Documents query parameters, response fields, and error codes',
      'Every endpoint includes a working synthetic curl example',
    ],
    skills: [
      { name: 'technical-writing', level: 3, weight: 2 },
      { name: 'rest-apis', level: 2, weight: 1 },
    ],
    effortHours: 7,
    dueDaysAhead: 44,
    compensation: 'volunteer',
    amountInr: null,
    revisionLimit: 2,
    sdgTags: [9, 16],
    isGreen: false,
    supervisorNote: 'Sample demo documentation task.',
  },
  {
    orgKey: 'civic-data',
    title: '[Demo] Student Commute Mode Visualization Chart Pack',
    summary:
      '[Demo] Synthetic task: turn an anonymized sample commute survey dataset into 4 clear charts comparing walking, cycling, bus, and rail.',
    deliverable: 'SVG/PNG chart pack and a 1-page methodology note.',
    acceptanceCriteria: [
      'Uses colorblind-safe palettes and direct data labels',
      'Clearly cites sample size and synthetic dataset note',
    ],
    skills: [
      { name: 'data-visualization', level: 3, weight: 2 },
      { name: 'data-analysis', level: 2, weight: 1 },
    ],
    effortHours: 9,
    dueDaysAhead: 52,
    compensation: 'volunteer',
    amountInr: null,
    revisionLimit: 2,
    sdgTags: [11, 13],
    isGreen: true,
    supervisorNote: 'Sample demo green analytics task.',
  },
  {
    orgKey: 'civic-data',
    title: '[Demo] Accessible Course Catalog Filter Widget',
    summary:
      '[Demo] Synthetic task: build a keyboard-navigable HTML/CSS/JS filter bar for searching a sample list of 20 interdisciplinary electives.',
    deliverable: 'Self-contained HTML/CSS/JS bundle with ARIA attributes.',
    acceptanceCriteria: [
      'Supports keyboard-only filtering and focus management',
      'Zero external runtime dependencies required',
    ],
    skills: [
      { name: 'html-css', level: 2, weight: 1 },
      { name: 'javascript', level: 3, weight: 2 },
      { name: 'accessibility-design', level: 2, weight: 1 },
    ],
    effortHours: 12,
    dueDaysAhead: 58,
    compensation: 'paid',
    amountInr: 1100,
    revisionLimit: 2,
    sdgTags: [4, 10],
    isGreen: false,
    supervisorNote: 'Sample paid demo task (30 SkillCoin stake applies on application).',
  },

  // --- Org 3: Sample: Community Design Collective (demo) (4 tasks) ---
  {
    orgKey: 'design-collective',
    title: '[Demo] Volunteer Orientation Slide Deck Redesign',
    summary:
      '[Demo] Synthetic task: refresh a 12-slide volunteer welcome deck with consistent typography, icons, and a clear 3-step onboarding flow.',
    deliverable: 'Editable slide deck (PDF + Figma/PPTX export).',
    acceptanceCriteria: [
      'Uses a cohesive 2-color palette and legible 16pt+ body text',
      'Includes a dedicated slide for community guidelines',
    ],
    skills: [
      { name: 'presentation-design', level: 2, weight: 2 },
      { name: 'storytelling', level: 2, weight: 1 },
    ],
    effortHours: 5,
    dueDaysAhead: 35,
    compensation: 'volunteer',
    amountInr: null,
    revisionLimit: 2,
    sdgTags: [4, 17],
    isGreen: false,
    supervisorNote: 'Sample demo design & communication task.',
  },
  {
    orgKey: 'design-collective',
    title: '[Demo] Mobile Task Card Wireframe Kit in Figma',
    summary:
      '[Demo] Synthetic task: design reusable mobile card wireframes showing skill tags, effort hours, and SDG badges in a compact layout.',
    deliverable: 'Figma component link and exported PNG screen previews.',
    acceptanceCriteria: [
      'Includes default, hover/focus, and empty states',
      'Maintains 44px minimum touch target height for buttons',
    ],
    skills: [
      { name: 'figma', level: 3, weight: 2 },
      { name: 'ui-ux-design', level: 3, weight: 2 },
    ],
    effortHours: 12,
    dueDaysAhead: 46,
    compensation: 'paid',
    amountInr: 1000,
    revisionLimit: 2,
    sdgTags: [8, 9],
    isGreen: false,
    supervisorNote: 'Sample paid demo task (30 SkillCoin stake applies on application).',
  },
  {
    orgKey: 'design-collective',
    title: '[Demo] 60-Second Campus Skill-Sharing Explainer Reel',
    summary:
      '[Demo] Synthetic task: edit a 60-second vertical explainer video using provided stock/synthetic clips, captions, and clean motion titles.',
    deliverable: '1080x1920 MP4 video with burned-in captions and SRT file.',
    acceptanceCriteria: [
      'Audio levels normalized with clear voiceover/music balance',
      'Includes burned-in readable subtitles throughout',
    ],
    skills: [
      { name: 'video-editing', level: 3, weight: 2 },
      { name: 'short-form-video', level: 2, weight: 1 },
      { name: 'motion-graphics', level: 2, weight: 1 },
    ],
    effortHours: 8,
    dueDaysAhead: 55,
    compensation: 'volunteer',
    amountInr: null,
    revisionLimit: 2,
    sdgTags: [4, 8],
    isGreen: false,
    supervisorNote: 'Sample demo media task.',
  },
  {
    orgKey: 'design-collective',
    title: '[Demo] Community Repair Cafe Social & Grant Brief',
    summary:
      '[Demo] Synthetic task: draft a concise 1-page mini-grant concept note and 3 social announcement captions for a student repair cafe.',
    deliverable: '2-page PDF/Markdown grant brief and 3 social post drafts.',
    acceptanceCriteria: [
      'Clearly states objectives, student roles, and measurable outputs',
      'Includes 3 platform-ready captions under 280 characters each',
    ],
    skills: [
      { name: 'grant-proposal-writing', level: 2, weight: 2 },
      { name: 'social-media-management', level: 2, weight: 1 },
    ],
    effortHours: 6,
    dueDaysAhead: 60,
    compensation: 'volunteer',
    amountInr: null,
    revisionLimit: 1,
    sdgTags: [12, 17],
    isGreen: false,
    supervisorNote: 'Sample demo writing & outreach task.',
  },
]);

export const DEMO_REQUESTER_EMAILS = Object.freeze(
  DEMO_REQUESTER_DEFS.map((d) => d.user.email)
);
export const DEMO_ORG_NAMES = Object.freeze(
  DEMO_REQUESTER_DEFS.map((d) => d.org.name)
);
export const DEMO_TASK_TITLES = Object.freeze(
  DEMO_TASK_DEFS.map((d) => d.title)
);

/**
 * Validates CLI preconditions before touching any database.
 * Refuses to run unless MONGO_URI is set and --confirm is passed.
 */
export function assertSeedDemoPreconditions({
  argv = process.argv.slice(2),
  env = process.env,
} = {}) {
  if (!argv.includes('--confirm')) {
    throw new Error(
      'Refusing to run seed:demo without --confirm flag. Pass --confirm to proceed.'
    );
  }
  if (!env.MONGO_URI || !String(env.MONGO_URI).trim()) {
    throw new Error(
      'Refusing to run seed:demo: MONGO_URI environment variable is not set.'
    );
  }
}

/**
 * Idempotently upserts the 3 demo organisations, 3 demo requesters,
 * and 14 published demo tasks without modifying or deleting any existing data.
 */
export async function seedDemo({ nowDate = new Date() } = {}) {
  const baseTime = nowDate instanceof Date ? nowDate : new Date(nowDate);
  const unusableSecret = crypto.randomBytes(32).toString('hex');
  const unusablePasswordHash = await bcrypt.hash(unusableSecret, BCRYPT_ROUNDS);

  const orgByKey = new Map();
  const requesterByKey = new Map();

  let requestersCreated = 0;
  let orgsCreated = 0;
  let tasksCreated = 0;

  // 1. Upsert 3 demo requester accounts + 3 verified demo organisations
  for (const def of DEMO_REQUESTER_DEFS) {
    const existingUser = await User.findOne({ email: def.user.email });
    const reqUser = await User.findOneAndUpdate(
      { email: def.user.email },
      {
        $setOnInsert: {
          name: def.user.name,
          email: def.user.email,
          passwordHash: unusablePasswordHash,
          role: def.user.role,
          college: def.user.college,
          tokenVersion: 0,
          suspended: false,
          hidden: false,
          coinBalance: 0,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
    );
    if (!existingUser) requestersCreated += 1;
    requesterByKey.set(def.key, reqUser);

    const existingOrg = await Organisation.findOne({ ownerId: reqUser._id });
    const org = await Organisation.findOneAndUpdate(
      { ownerId: reqUser._id },
      {
        $setOnInsert: {
          ownerId: reqUser._id,
          name: def.org.name,
          type: def.org.type,
          description: def.org.description,
          contactEmail: def.org.contactEmail,
          website: def.org.website,
          status: 'verified',
          verifiedAt: baseTime,
          ratingAvg: 0,
          ratingCount: 0,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
    );
    if (!existingOrg) orgsCreated += 1;
    orgByKey.set(def.key, org);
  }

  // 2. Upsert 14 Published tasks across the 3 demo organisations
  for (const task of DEMO_TASK_DEFS) {
    const org = orgByKey.get(task.orgKey);
    const requester = requesterByKey.get(task.orgKey);
    const dueDate = new Date(
      baseTime.getTime() + task.dueDaysAhead * 24 * 60 * 60 * 1000
    );

    const scopeCard = {
      title: task.title,
      summary: task.summary,
      deliverable: task.deliverable,
      acceptanceCriteria: [...task.acceptanceCriteria],
      skills: task.skills.map((s) => ({ ...s })),
      effortHours: task.effortHours,
      dueDate,
      compensation: task.compensation,
      amountInr: task.amountInr,
      revisionLimit: task.revisionLimit,
      sdgTags: [...task.sdgTags],
      isGreen: task.isGreen,
      supervisorNote: task.supervisorNote,
      teamSize: 1,
    };

    const validation = strictPublishSchema.safeParse(scopeCard);
    if (!validation.success) {
      const details = validation.error.issues
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('; ');
      throw new Error(`Demo task "${task.title}" failed Scope Clarity Card validation: ${details}`);
    }

    const existingProject = await Project.findOne({
      orgId: org._id,
      'scopeCard.title': task.title,
    });

    await Project.findOneAndUpdate(
      { orgId: org._id, 'scopeCard.title': task.title },
      {
        $setOnInsert: {
          orgId: org._id,
          createdBy: requester._id,
          status: 'Published',
          publishedAt: baseTime,
          visibleToAllAt: baseTime,
          isUrgent: false,
          teamSize: 1,
          removed: false,
          scopeCard,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
    );

    if (!existingProject) tasksCreated += 1;
  }

  return {
    requestersTotal: DEMO_REQUESTER_DEFS.length,
    orgsTotal: DEMO_REQUESTER_DEFS.length,
    tasksTotal: DEMO_TASK_DEFS.length,
    requestersCreated,
    orgsCreated,
    tasksCreated,
  };
}

// Direct CLI execution
const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  dotenv.config();
  (async () => {
    try {
      assertSeedDemoPreconditions({
        argv: process.argv.slice(2),
        env: process.env,
      });
      await mongoose.connect(process.env.MONGO_URI);
      const summary = await seedDemo();
      console.log('Demo seed completed:', JSON.stringify(summary));
      await mongoose.disconnect();
      process.exit(0);
    } catch (err) {
      console.error('Demo seed failed:', err.message);
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect().catch(() => {});
      }
      process.exit(1);
    }
  })();
}

export default seedDemo;
