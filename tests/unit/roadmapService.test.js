import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import {
  gapAnalysis,
  buildTemplateSummary,
  validateSummarySkills,
  generateRoadmapSummary,
} from '../../src/services/roadmapService.js';
import { LlmUsage } from '../../src/models/LlmUsage.js';

describe('Unit: Roadmap Service (services/roadmapService.js)', () => {
  let mongoServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    await LlmUsage.init();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await LlmUsage.deleteMany({});
  });

  describe('gapAnalysis', () => {
    const profile = {
      skills: [
        { name: 'figma', level: 1 },
        { name: 'react', level: 3 },
      ],
    };

    const openTasks = [
      {
        _id: 'task-1',
        title: 'Figma UI Basics',
        scopeCard: {
          skills: [{ name: 'figma', level: 2 }],
        },
      },
      {
        _id: 'task-2',
        title: 'Figma Advanced System',
        scopeCard: {
          skills: [{ name: 'figma', level: 4 }],
        },
      },
      {
        _id: 'task-3',
        title: 'Figma Component Library',
        scopeCard: {
          skills: [{ name: 'figma', level: 2 }],
        },
      },
      {
        _id: 'task-4',
        title: 'Python Scripting',
        scopeCard: {
          skills: [{ name: 'python', level: 1 }],
        },
      },
      {
        _id: 'task-5',
        title: 'React Dashboard',
        scopeCard: {
          skills: [{ name: 'react', level: 2 }], // student has level 3, so not a gap
        },
      },
    ];

    it('ranks gaps by demandCount descending with stepping stone tasks', () => {
      const gaps = gapAnalysis(profile, openTasks);

      // Figma is demanded by task-1, task-2, task-3 (demandCount: 3)
      // Python is demanded by task-4 (demandCount: 1)
      // React is level 2 <= student level 3 (not a gap)
      expect(gaps).toHaveLength(2);

      const figmaGap = gaps[0];
      expect(figmaGap.skill).toBe('figma');
      expect(figmaGap.currentLevel).toBe(1);
      expect(figmaGap.targetLevel).toBe(4);
      expect(figmaGap.demandCount).toBe(3);

      // Stepping stone tasks: need skill at no more than 1 level above student's current level (1 + 1 = 2)
      // task-1 (level 2) and task-3 (level 2) qualify. task-2 (level 4) does NOT qualify.
      expect(figmaGap.stepTasks).toHaveLength(2);
      const stepTaskIds = figmaGap.stepTasks.map((t) => t.projectId);
      expect(stepTaskIds).toContain('task-1');
      expect(stepTaskIds).toContain('task-3');
      expect(stepTaskIds).not.toContain('task-2');

      const pythonGap = gaps[1];
      expect(pythonGap.skill).toBe('python');
      expect(pythonGap.currentLevel).toBe(0);
      expect(pythonGap.targetLevel).toBe(1);
      expect(pythonGap.demandCount).toBe(1);
      expect(pythonGap.stepTasks).toHaveLength(1);
      expect(pythonGap.stepTasks[0].projectId).toBe('task-4');
    });

    it('limits stepping stone tasks to at most 3', () => {
      const tasksWithManySteppingStones = [
        { _id: 't-1', title: 'Task 1', scopeCard: { skills: [{ name: 'python', level: 1 }] } },
        { _id: 't-2', title: 'Task 2', scopeCard: { skills: [{ name: 'python', level: 1 }] } },
        { _id: 't-3', title: 'Task 3', scopeCard: { skills: [{ name: 'python', level: 1 }] } },
        { _id: 't-4', title: 'Task 4', scopeCard: { skills: [{ name: 'python', level: 1 }] } },
        { _id: 't-5', title: 'Task 5', scopeCard: { skills: [{ name: 'python', level: 1 }] } },
      ];

      const gaps = gapAnalysis({ skills: [] }, tasksWithManySteppingStones);
      expect(gaps).toHaveLength(1);
      expect(gaps[0].demandCount).toBe(5);
      expect(gaps[0].stepTasks).toHaveLength(3);
    });

    it('limits to top 5 gaps', () => {
      const tasks = [
        { _id: 't-1', title: 'T1', scopeCard: { skills: [{ name: 'python', level: 2 }] } },
        { _id: 't-2', title: 'T2', scopeCard: { skills: [{ name: 'react', level: 2 }] } },
        { _id: 't-3', title: 'T3', scopeCard: { skills: [{ name: 'figma', level: 2 }] } },
        { _id: 't-4', title: 'T4', scopeCard: { skills: [{ name: 'sql', level: 2 }] } },
        { _id: 't-5', title: 'T5', scopeCard: { skills: [{ name: 'html-css', level: 2 }] } },
        { _id: 't-6', title: 'T6', scopeCard: { skills: [{ name: 'node-js', level: 2 }] } },
        { _id: 't-7', title: 'T7', scopeCard: { skills: [{ name: 'typescript', level: 2 }] } },
      ];

      const gaps = gapAnalysis({ skills: [] }, tasks);
      expect(gaps).toHaveLength(5);
    });
  });

  describe('validateSummarySkills & buildTemplateSummary', () => {
    const gaps = [
      { skill: 'figma', currentLevel: 1, targetLevel: 2, demandCount: 2, stepTasks: [] },
      { skill: 'react', currentLevel: 0, targetLevel: 1, demandCount: 1, stepTasks: [] },
    ];

    it('buildTemplateSummary produces 3 encouraging sentences mentioning only gap skills', () => {
      const summary = buildTemplateSummary(gaps);
      expect(typeof summary).toBe('string');
      expect(summary).toContain('figma');
      expect(summary).toContain('react');

      // Check validation
      expect(validateSummarySkills(summary, gaps)).toBe(true);
    });

    it('validateSummarySkills accepts summaries mentioning only allowed skills', () => {
      const validText =
        'Focusing on figma and react will expand your opportunities. Stepping stone projects let you grow step by step. Keep practicing to make your applications stand out.';
      expect(validateSummarySkills(validText, gaps)).toBe(true);
    });

    it('validateSummarySkills rejects summaries mentioning unapproved skills from controlled vocabulary', () => {
      const invalidText =
        'You should also learn python and machine-learning-basics to qualify for data science roles. This will help you grow. Keep practicing.';
      expect(validateSummarySkills(invalidText, gaps)).toBe(false);
    });
  });

  describe('generateRoadmapSummary', () => {
    const gaps = [
      { skill: 'figma', currentLevel: 1, targetLevel: 2, demandCount: 2, stepTasks: [] },
    ];

    it('returns AI summary with source "ai" when guard passes', async () => {
      const mockValidProvider = {
        name: 'valid',
        adapter: {
          generate: async () => ({
            text: 'Focusing on figma will open up opportunities. Stepping stone tasks help you grow. Keep practicing to make your applications shine.',
            usage: { promptTokens: 10, completionTokens: 10 },
          }),
        },
      };

      const result = await generateRoadmapSummary(gaps, {
        providerOverride: mockValidProvider,
      });
      expect(result.source).toBe('ai');
      expect(typeof result.summary).toBe('string');
      expect(validateSummarySkills(result.summary, gaps)).toBe(true);
    });

    it('falls back to template summary with source "template" on guard violation', async () => {
      const mockInventProvider = {
        name: 'inventing',
        adapter: {
          generate: async () => ({
            text: 'You should learn python and machine-learning-basics to become an engineer. Practice daily. You will succeed.',
            usage: { promptTokens: 10, completionTokens: 10 },
          }),
        },
      };

      const result = await generateRoadmapSummary(gaps, {
        providerOverride: mockInventProvider,
      });

      expect(result.source).toBe('template');
      expect(result.summary).toContain('figma');
    });

    it('falls back to template summary with source "template" on gateway failure', async () => {
      const mockFailProvider = {
        name: 'failing',
        adapter: {
          generate: async () => {
            throw new Error('LLM connection timed out');
          },
        },
      };

      const result = await generateRoadmapSummary(gaps, {
        providerOverride: mockFailProvider,
      });

      expect(result.source).toBe('template');
      expect(result.summary).toContain('figma');
    });
  });
});
