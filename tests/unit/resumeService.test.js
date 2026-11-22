import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import {
  buildFacts,
  getAllowedNumbers,
  buildResumeTemplate,
  buildLinkedInTemplate,
  validateGuard,
  generateDraft,
  DISCLAIMER,
} from '../../src/services/resumeService.js';
import { LlmUsage } from '../../src/models/LlmUsage.js';
import { User } from '../../src/models/User.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { Project } from '../../src/models/Project.js';
import { Organisation } from '../../src/models/Organisation.js';

describe('Unit: Resume Service (services/resumeService.js)', () => {
  let mongoServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    await LlmUsage.init();
    await User.init();
    await StudentProfile.init();
    await Project.init();
    await Organisation.init();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await LlmUsage.deleteMany({});
    await User.deleteMany({});
    await StudentProfile.deleteMany({});
    await Project.deleteMany({});
    await Organisation.deleteMany({});
  });

  const mockPassport = {
    skills: [{ name: 'figma', level: 2 }, { name: 'html-css', level: 1 }],
    completedTasks: [
      {
        title: 'Campus Portal Wireframe',
        organisation: 'Design Department',
        effortHours: 10,
      },
      {
        title: 'Club Landing Page',
        organisation: 'Tech Club',
        effortHours: 15,
      },
    ],
    totals: {
      tasks: 2,
      hours: 25,
      greenTasks: 0,
    },
    badges: ['first_task', 'streak_7'],
  };

  describe('buildFacts and Template Generation', () => {
    it('builds structured facts from verified passport', () => {
      const facts = buildFacts(mockPassport);
      expect(facts.skills).toEqual(['figma', 'html-css']);
      expect(facts.completedTasks).toEqual([
        'Campus Portal Wireframe',
        'Club Landing Page',
      ]);
      expect(facts.organisations).toEqual(['Design Department', 'Tech Club']);
      expect(facts.hours).toBe(25);
      expect(facts.taskCount).toBe(2);
      expect(facts.badges).toEqual(['first_task', 'streak_7']);

      const allowedNums = getAllowedNumbers(facts);
      expect(allowedNums.has(25)).toBe(true);
      expect(allowedNums.has(2)).toBe(true);
    });

    it('buildResumeTemplate outputs bullet points using only the facts', () => {
      const facts = buildFacts(mockPassport);
      const resume = buildResumeTemplate(facts);

      expect(resume).toContain('• Completed 2 verified projects for Design Department, Tech Club');
      expect(resume).toContain('25 estimated hours');
      expect(resume).toContain('figma, html-css');
      expect(resume).toContain('Campus Portal Wireframe, Club Landing Page');
      expect(resume).toContain('first_task, streak_7');
    });

    it('buildLinkedInTemplate outputs short paragraph using only the facts', () => {
      const facts = buildFacts(mockPassport);
      const linkedin = buildLinkedInTemplate(facts);

      expect(linkedin).toContain('completed 2 verified projects with Design Department, Tech Club');
      expect(linkedin).toContain('25 estimated hours');
      expect(linkedin).toContain('figma, html-css');
    });
  });

  describe('validateGuard', () => {
    const facts = buildFacts(mockPassport);
    const knownOrgs = ['Design Department', 'Tech Club', 'Drama Society'];

    it('accepts text matching factual numbers, organisations, and skills', () => {
      const validText =
        'Completed 2 verified projects with Design Department and Tech Club, contributing 25 hours applying figma and html-css.';
      const result = validateGuard(validText, facts, knownOrgs);
      expect(result.valid).toBe(true);
    });

    it('rejects text containing invented numbers', () => {
      const invalidText =
        'Completed 5 projects contributing 100 hours with Design Department.';
      const result = validateGuard(invalidText, facts, knownOrgs);
      expect(result.valid).toBe(false);
      expect(result.reason).toContain('Invented number');
    });

    it('rejects text containing invented organisations', () => {
      const invalidText =
        'Completed 2 verified projects at Google and Tech Club applying figma.';
      const result = validateGuard(invalidText, facts, knownOrgs);
      expect(result.valid).toBe(false);
      expect(result.reason).toContain('Invented organisation');
    });

    it('rejects text containing invented platform organisations', () => {
      const invalidText =
        'Completed 2 verified projects for Drama Society applying figma.';
      const result = validateGuard(invalidText, facts, knownOrgs);
      expect(result.valid).toBe(false);
      expect(result.reason).toContain('Invented organisation');
    });

    it('rejects text containing invented skills from vocabulary', () => {
      const invalidText =
        'Completed 2 verified projects applying python and machine-learning-basics.';
      const result = validateGuard(invalidText, facts, knownOrgs);
      expect(result.valid).toBe(false);
      expect(result.reason).toContain('Invented skill');
    });
  });

  describe('generateDraft Fallback and Guard Enforcement', () => {
    it('throws 409 NO_VERIFIED_WORK if student has no completed tasks', async () => {
      const student = await User.create({
        name: 'Empty Student',
        email: 'empty@campus.edu',
        passwordHash: 'dummyhash123',
        role: 'student',
      });
      await StudentProfile.create({
        userId: student._id,
        bio: 'No tasks completed yet',
        skills: [{ name: 'figma', level: 1 }],
      });

      await expect(
        generateDraft(student._id, { style: 'resume' })
      ).rejects.toMatchObject({
        status: 409,
        code: 'NO_VERIFIED_WORK',
      });
    });

    it('returns template draft when AI invents numbers or organisations', async () => {
      const student = await User.create({
        name: 'Active Student',
        email: 'active@campus.edu',
        passwordHash: 'dummyhash123',
        role: 'student',
      });
      await StudentProfile.create({
        userId: student._id,
        bio: 'Has completed tasks',
        skills: [{ name: 'figma', level: 1 }],
      });
      const org = await Organisation.create({
        ownerId: new mongoose.Types.ObjectId(),
        name: 'Design Department',
        type: 'department',
        contactEmail: 'design@campus.edu',
        verificationStatus: 'verified',
      });
      await Project.create({
        orgId: org._id,
        createdBy: org.ownerId,
        assignedTo: student._id,
        status: 'Accepted',
        title: 'Campus Design',
        scopeCard: {
          title: 'Campus Design',
          summary: 'Summary',
          deliverable: 'Deliverable',
          acceptanceCriteria: ['Criteria'],
          dueDate: new Date(),
          effortHours: 10,
          skills: [{ name: 'figma', level: 1 }],
        },
      });

      const mockInventProvider = {
        name: 'inventing',
        adapter: {
          generate: async () => ({
            text: 'Worked on 99 projects with 500 hours at Google.',
            usage: { promptTokens: 10, completionTokens: 10 },
          }),
        },
      };

      const result = await generateDraft(student._id, {
        style: 'resume',
        providerOverride: mockInventProvider,
      });

      expect(result.source).toBe('template');
      expect(result.draft).toContain('Completed 1 verified project');
      expect(result.disclaimer).toBe(DISCLAIMER);
    });
  });
});
