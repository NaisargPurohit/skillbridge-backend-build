import { scoreMatch, toPreview, toFull } from '../../src/services/matchService.js';
import { MATCH_CONFIG } from '../../src/config/match.js';

describe('Unit: Match Engine (services/matchService.js)', () => {
  const baseClock = new Date('2026-11-11T12:00:00.000Z');

  describe('Configuration', () => {
    test('weights sum to exactly 1.0', () => {
      const { skill, availability, reliability, interest, activity } = MATCH_CONFIG.weights;
      const sum = skill + availability + reliability + interest + activity;
      expect(Math.round(sum * 100) / 100).toBe(1.0);
      expect(skill).toBe(0.50);
      expect(availability).toBe(0.15);
      expect(reliability).toBe(0.15);
      expect(interest).toBe(0.10);
      expect(activity).toBe(0.10);
      expect(MATCH_CONFIG.neutralReliability).toBe(60);
      expect(MATCH_CONFIG.minRatingsForReliability).toBe(3);
    });
  });

  describe('Table of Fixtures with Hand-Calculated Expected Totals', () => {
    test('Fixture 1: Perfect match across all dimensions yields total 100', () => {
      const profile = {
        skills: [
          { name: 'react', level: 3 },
          { name: 'node', level: 2 },
        ],
        weeklyHours: 20,
        ratingAvg: 5.0,
        ratingCount: 5,
        onTimeRate: 100,
        sdgInterests: [4],
        interests: ['react', 'node'],
      };

      const project = {
        scopeCard: {
          skills: [
            { name: 'react', level: 3, weight: 2 },
            { name: 'node', level: 2, weight: 1 },
          ],
          effortHours: 10,
          dueDate: new Date(baseClock.getTime() + 14 * 24 * 3600 * 1000), // 2 weeks
          sdgTags: [4],
        },
      };

      const result = scoreMatch({
        profile,
        project,
        activeDaysLast30: 30,
        now: baseClock,
      });

      expect(result.components.skill.score).toBe(100);
      expect(result.components.availability.score).toBe(100);
      expect(result.components.reliability.score).toBe(100);
      expect(result.components.interest.score).toBe(100);
      expect(result.components.activity.score).toBe(100);
      expect(result.total).toBe(100);

      const preview = toPreview(result);
      expect(preview.total).toBe(100);
      expect(preview.reason).toContain('Matched all required skills');
    });

    test('Fixture 2: Hand-calculated partial match agrees within rounding', () => {
      // Hand calculation breakdown:
      // Skill:
      //   figma (req 2, w 2): student 4 -> min(4/2, 1) = 1 -> 2 * 1 = 2
      //   html (req 2, w 1): student 1 -> min(1/2, 1) = 0.5 -> 1 * 0.5 = 0.5
      //   css (req 3, w 1): student 0 -> 1 * 0 = 0
      //   total weight = 4. weightedSum = 2.5. skillScore = 2.5 / 4 * 100 = 62.5%
      //   weighted = 62.5 * 0.50 = 31.25
      // Availability:
      //   effort 15h, 1 week -> required 15h/week. student has 5h/week
      //   availScore = 5 / 15 * 100 = 33.333%
      //   weighted = 33.333% * 0.15 = 5.00
      // Reliability:
      //   4 ratings (>= 3). ratingAvg 4.0 -> scaled = 80. onTimeRate = 80.
      //   relScore = (80 + 80) / 2 = 80%
      //   weighted = 80 * 0.15 = 12.00
      // Interest:
      //   project targets: 1 SDG (13) + 3 skills = 4
      //   student has SDG 13 -> 1 match
      //   interestScore = 1 / 4 * 100 = 25%
      //   weighted = 25 * 0.10 = 2.50
      // Activity:
      //   15 / 30 * 100 = 50%
      //   weighted = 50 * 0.10 = 5.00
      // Total sum = 31.25 + 5.00 + 12.00 + 2.50 + 5.00 = 55.75 -> round = 56

      const profile = {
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

      const project = {
        scopeCard: {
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

      const result = scoreMatch({
        profile,
        project,
        activeDaysLast30: 15,
        now: baseClock,
      });

      expect(result.components.skill.score).toBe(62.5);
      expect(result.components.availability.score).toBeCloseTo(33.33, 1);
      expect(result.components.reliability.score).toBe(80);
      expect(result.components.interest.score).toBe(25);
      expect(result.components.activity.score).toBe(50);
      expect(result.total).toBe(56);

      // Verify reason names real matched and missing skills
      const preview = toPreview(result);
      expect(preview.total).toBe(56);
      expect(preview.reason).toContain('figma');
      expect(preview.reason).toContain('html');
      expect(preview.reason).toContain('css');
      expect(preview.reason).toContain('missing css');
    });

    test('Fixture 3: Low match student with high activity and neutral reliability', () => {
      const profile = {
        skills: [{ name: 'python', level: 1 }],
        weeklyHours: 2,
        ratingAvg: 0,
        ratingCount: 0, // brand-new student -> 60
        onTimeRate: 0,
        sdgInterests: [], // unset -> 50
        interests: [],
      };

      const project = {
        scopeCard: {
          skills: [
            { name: 'python', level: 4, weight: 1 },
            { name: 'machine-learning', level: 3, weight: 2 },
          ],
          effortHours: 20,
          dueDate: new Date(baseClock.getTime() + 7 * 24 * 3600 * 1000), // 1 week -> req 20h/w
        },
      };

      const result = scoreMatch({
        profile,
        project,
        activeDaysLast30: 24, // 24/30 = 80%
        now: baseClock,
      });

      // Skill: python 1/4 = 0.25 (weight 1), ml 0 (weight 2) -> 0.25 / 3 * 100 = 8.33%
      expect(result.components.skill.score).toBeCloseTo(8.33, 1);
      // Availability: 2h / 20h = 10%
      expect(result.components.availability.score).toBe(10);
      // Reliability: neutral 60
      expect(result.components.reliability.score).toBe(60);
      // Interest: neutral 50
      expect(result.components.interest.score).toBe(50);
      // Activity: 24 / 30 * 100 = 80%
      expect(result.components.activity.score).toBe(80);

      // Weighted: 8.33 * 0.5 (4.17) + 10 * 0.15 (1.5) + 60 * 0.15 (9.0) + 50 * 0.1 (5.0) + 80 * 0.1 (8.0)
      // 4.17 + 1.5 + 9.0 + 5.0 + 8.0 = 27.67 -> round = 28
      expect(result.total).toBe(28);
    });
  });

  describe('Edge Cases', () => {
    test('Edge case: student with no skills scores 0 on skill and lists missing skills', () => {
      const profile = {
        skills: [],
        weeklyHours: 10,
      };

      const project = {
        scopeCard: {
          skills: [
            { name: 'typescript', level: 2, weight: 1 },
            { name: 'docker', level: 1, weight: 1 },
          ],
          effortHours: 5,
        },
      };

      const result = scoreMatch({
        profile,
        project,
        activeDaysLast30: 0,
        now: baseClock,
      });

      expect(result.components.skill.score).toBe(0);
      expect(result.components.skill.details.matched).toHaveLength(0);
      expect(result.components.skill.details.missing).toHaveLength(2);
      expect(result.reasons[0]).toContain('Missing all required skills');
      expect(result.reasons[0]).toContain('typescript');
      expect(result.reasons[0]).toContain('docker');
    });

    test('Edge case: student skill level above requirement caps ratio at 1.0', () => {
      const profile = {
        skills: [{ name: 'python', level: 5 }],
      };

      const project = {
        scopeCard: {
          skills: [{ name: 'python', level: 2, weight: 1 }],
          effortHours: 5,
        },
      };

      const result = scoreMatch({
        profile,
        project,
        activeDaysLast30: 0,
        now: baseClock,
      });

      // Level 5 on required level 2 is capped at 1.0 (100%), not 250%
      expect(result.components.skill.score).toBe(100);
      expect(result.components.skill.details.matched[0].studentLevel).toBe(5);
      expect(result.components.skill.details.matched[0].requiredLevel).toBe(2);
    });

    test('Edge case: past due date sets availability to 0 and flags pastDue', () => {
      const profile = {
        skills: [{ name: 'react', level: 3 }],
        weeklyHours: 40,
      };

      const project = {
        scopeCard: {
          skills: [{ name: 'react', level: 3, weight: 1 }],
          effortHours: 5,
          dueDate: new Date(baseClock.getTime() - 24 * 3600 * 1000), // Yesterday
        },
      };

      const result = scoreMatch({
        profile,
        project,
        activeDaysLast30: 10,
        now: baseClock,
      });

      expect(result.components.availability.score).toBe(0);
      expect(result.components.availability.details.pastDue).toBe(true);
      expect(result.reasons.some((r) => r.includes('deadline has already passed'))).toBe(true);
    });

    test('Edge case: brand-new student with fewer than 3 ratings gets neutral 60 reliability', () => {
      const profileZeroRatings = {
        skills: [],
        ratingAvg: 0,
        ratingCount: 0,
      };
      const profileTwoRatings = {
        skills: [],
        ratingAvg: 5.0,
        ratingCount: 2,
      };

      const res0 = scoreMatch({ profile: profileZeroRatings, project: {}, activeDaysLast30: 0 });
      const res2 = scoreMatch({ profile: profileTwoRatings, project: {}, activeDaysLast30: 0 });

      expect(res0.components.reliability.score).toBe(60);
      expect(res0.components.reliability.details.isNewStudent).toBe(true);
      expect(res2.components.reliability.score).toBe(60);
      expect(res2.components.reliability.details.isNewStudent).toBe(true);
    });

    test('Edge case: student with exactly 3 ratings gets calculated reliability', () => {
      const profileThreeRatings = {
        skills: [],
        ratingAvg: 4.5,
        ratingCount: 3,
        onTimeRate: 90,
      };

      const res = scoreMatch({ profile: profileThreeRatings, project: {}, activeDaysLast30: 0 });

      // (4.5 / 5 * 100 + 90) / 2 = (90 + 90) / 2 = 90
      expect(res.components.reliability.score).toBe(90);
      expect(res.components.reliability.details.isNewStudent).toBe(false);
    });
  });

  describe('Determinism & Pure Function Contracts', () => {
    test('calling scoreMatch twice with identical inputs produces identical results', () => {
      const profile = {
        skills: [
          { name: 'javascript', level: 3 },
          { name: 'css', level: 2 },
        ],
        weeklyHours: 15,
        ratingAvg: 4.2,
        ratingCount: 6,
        onTimeRate: 85,
        sdgInterests: [7, 11],
        interests: ['clean-energy'],
      };

      const project = {
        scopeCard: {
          skills: [
            { name: 'javascript', level: 2, weight: 2 },
            { name: 'css', level: 3, weight: 1 },
          ],
          effortHours: 12,
          dueDate: new Date(baseClock.getTime() + 10 * 24 * 3600 * 1000),
          sdgTags: [7],
        },
      };

      const run1 = scoreMatch({ profile, project, activeDaysLast30: 18, now: baseClock });
      const run2 = scoreMatch({ profile, project, activeDaysLast30: 18, now: baseClock });

      expect(run1).toEqual(run2);
      expect(JSON.stringify(run1)).toBe(JSON.stringify(run2));
    });

    test('toPreview returns { total, reason } and toFull returns everything', () => {
      const profile = {
        skills: [{ name: 'python', level: 2 }],
        weeklyHours: 10,
      };
      const project = {
        scopeCard: {
          skills: [
            { name: 'python', level: 2, weight: 1 },
            { name: 'sql', level: 2, weight: 1 },
          ],
          effortHours: 5,
        },
      };

      const result = scoreMatch({ profile, project, activeDaysLast30: 5, now: baseClock });
      const preview = toPreview(result);
      const full = toFull(result);

      expect(preview).toHaveProperty('total');
      expect(preview).toHaveProperty('reason');
      expect(typeof preview.total).toBe('number');
      expect(typeof preview.reason).toBe('string');
      expect(preview.reason).toContain('python');
      expect(preview.reason).toContain('sql');

      expect(full).toHaveProperty('total');
      expect(full).toHaveProperty('components');
      expect(full).toHaveProperty('reasons');
      expect(full.components).toHaveProperty('skill');
      expect(full.components).toHaveProperty('availability');
      expect(full.components).toHaveProperty('reliability');
      expect(full.components).toHaveProperty('interest');
      expect(full.components).toHaveProperty('activity');
    });
  });
});

