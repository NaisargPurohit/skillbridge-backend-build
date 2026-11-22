import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import {
  howToImprove,
  friendlyText,
  extractNumbers,
  setsAreEqual,
} from '../../src/services/matchImprovementService.js';
import { scoreMatch } from '../../src/services/matchService.js';
import { LlmUsage } from '../../src/models/LlmUsage.js';

describe('Unit: Match Improvement Service & Number Guard', () => {
  let mongoReplSet;
  const baseClock = new Date('2026-11-20T12:00:00.000Z');

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(mongoReplSet.getUri());
    await LlmUsage.init();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoReplSet.stop();
  });

  beforeEach(async () => {
    await LlmUsage.deleteMany({});
  });

  // Fixture 2 from matchService.test.js
  const fixtureProfile = {
    skills: [
      { name: 'figma', level: 4 },
      { name: 'html', level: 1 },
    ],
    weeklyHours: 5,
    ratingAvg: 4.0,
    ratingCount: 4,
    onTimeRate: 80,
    sdgInterests: [13],
    interests: [],
  };

  const fixtureProject = {
    title: 'Website Redesign',
    scopeCard: {
      title: 'Website Redesign',
      skills: [
        { name: 'figma', level: 2, weight: 2 },
        { name: 'html', level: 2, weight: 1 },
        { name: 'css', level: 3, weight: 1 },
      ],
      effortHours: 15,
      dueDate: new Date(baseClock.getTime() + 7 * 24 * 3600 * 1000), // 1 week
      sdgTags: [13],
    },
  };

  describe('howToImprove Simulation', () => {
    test('improvement simulation gains are correct for fixture profiles', () => {
      const baseResult = scoreMatch({
        profile: fixtureProfile,
        project: fixtureProject,
        activeDaysLast30: 15,
        now: baseClock,
      });

      const suggestions = howToImprove(fixtureProfile, fixtureProject, {
        activeDaysLast30: 15,
        now: baseClock,
      });

      expect(suggestions.length).toBeGreaterThan(0);
      expect(suggestions.length).toBeLessThanOrEqual(3);

      // Verify that suggestions are sorted by gain descending
      for (let i = 0; i < suggestions.length - 1; i++) {
        expect(suggestions[i].gain).toBeGreaterThanOrEqual(suggestions[i + 1].gain);
      }

      // Check each suggestion against ground-truth simulation
      for (const sug of suggestions) {
        if (sug.action === 'add_skill') {
          const modProfile = {
            ...fixtureProfile,
            skills: fixtureProfile.skills
              .filter((s) => s.name !== sug.skill)
              .concat([{ name: sug.skill, level: sug.toLevel }]),
          };
          const simRes = scoreMatch({
            profile: modProfile,
            project: fixtureProject,
            activeDaysLast30: 15,
            now: baseClock,
          });
          const expectedGain = simRes.total - baseResult.total;
          expect(sug.gain).toBe(expectedGain);
        } else if (sug.action === 'increase_availability') {
          const modProfile = {
            ...fixtureProfile,
            weeklyHours: sug.weeklyHours,
          };
          const simRes = scoreMatch({
            profile: modProfile,
            project: fixtureProject,
            activeDaysLast30: 15,
            now: baseClock,
          });
          const expectedGain = simRes.total - baseResult.total;
          expect(sug.gain).toBe(expectedGain);
        }
      }
    });
  });

  describe('Number Guard & Template Fallback', () => {
    test('extractNumbers parses all integers and decimals correctly', () => {
      const set = extractNumbers('Score is 85% with 2 skills and 12.5 hours.');
      expect(set.has(85)).toBe(true);
      expect(set.has(2)).toBe(true);
      expect(set.has(12.5)).toBe(true);
      expect(set.size).toBe(3);
    });

    test('setsAreEqual correctly checks mathematical set equality', () => {
      expect(setsAreEqual(new Set([1, 2, 3]), new Set([3, 2, 1]))).toBe(true);
      expect(setsAreEqual(new Set([1, 2]), new Set([1, 2, 3]))).toBe(false);
      expect(setsAreEqual(new Set([1, 2, 4]), new Set([1, 2, 3]))).toBe(false);
    });

    test('the number-guard rejects an altered rephrase with modified numbers', async () => {
      const matchResult = {
        total: 75,
        reasons: ['Strong alignment on 2 required skills'],
      };

      const alteredProvider = {
        name: 'altered',
        adapter: {
          generate: async () => ({
            text: 'You have a fantastic score of 95% on 2 required skills!',
            usage: { promptTokens: 10, completionTokens: 10 },
          }),
        },
      };

      const result = await friendlyText(matchResult, fixtureProject, {
        providerOverride: alteredProvider,
      });

      // The AI changed 75 to 95 -> rejected!
      expect(result.textSource).toBe('template');
      expect(result.text).toContain('75%');
    });

    test('number-guard accepts an AI output preserving the exact numbers', async () => {
      const matchResult = {
        total: 75,
        reasons: ['Matches your profile'],
      };

      const preservingProvider = {
        name: 'preserving',
        adapter: {
          generate: async () => ({
            text: 'We are thrilled to share that your match score is 75% for Website Redesign!',
            usage: { promptTokens: 10, completionTokens: 10 },
          }),
        },
      };

      const result = await friendlyText(matchResult, fixtureProject, {
        providerOverride: preservingProvider,
      });

      expect(result.textSource).toBe('ai');
      expect(result.text).toContain('75%');
    });

    test('fallback to template when AI gateway fails or throws', async () => {
      const matchResult = {
        total: 60,
        reasons: ['Good fit'],
      };

      const failingProvider = {
        name: 'failing',
        adapter: {
          generate: async () => {
            throw new Error('AI Unavailable');
          },
        },
      };

      const result = await friendlyText(matchResult, fixtureProject, {
        providerOverride: failingProvider,
      });

      expect(result.textSource).toBe('template');
      expect(result.text).toContain('60%');
    });
  });
});
