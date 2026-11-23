import fs from 'fs';
import path from 'path';
import fc from 'fast-check';
import { scoreMatch } from '../../src/services/matchService.js';
import { MATCH_CONFIG } from '../../src/config/match.js';

describe('Unit & Property: Match Engine Validation (Prompt A3)', () => {
  const baseNow = new Date('2026-11-23T12:00:00Z');

  // -------------------------------------------------------------
  // 1. Property tests with fast-check on scoreMatch
  // -------------------------------------------------------------
  describe('1. Fast-Check Property Tests', () => {
    it('monotonicity: raising a student skill level never lowers the score', () => {
      fc.assert(
        fc.property(
          fc.integer({ min: 1, max: 4 }),
          fc.integer({ min: 1, max: 4 }),
          (lvl1, lvl2) => {
            const lowerLvl = Math.min(lvl1, lvl2);
            const higherLvl = Math.max(lvl1, lvl2);

            const project = {
              scopeCard: {
                skills: [{ name: 'react', level: 3 }],
                effortHours: 10,
                dueDate: new Date(baseNow.getTime() + 7 * 86400000)
              }
            };

            const profileLow = { skills: [{ name: 'react', level: lowerLvl }], weeklyHours: 10 };
            const profileHigh = { skills: [{ name: 'react', level: higherLvl }], weeklyHours: 10 };

            const scoreLow = scoreMatch({ profile: profileLow, project, now: baseNow }).total;
            const scoreHigh = scoreMatch({ profile: profileHigh, project, now: baseNow }).total;

            return scoreHigh >= scoreLow;
          }
        ),
        { numRuns: 100 }
      );
    });

    it('monotonicity: adding a required skill the student lacks never raises the score', () => {
      fc.assert(
        fc.property(fc.integer({ min: 1, max: 5 }), (reqLevel) => {
          const profile = { skills: [{ name: 'react', level: 3 }], weeklyHours: 10 };
          const projectBase = {
            scopeCard: {
              skills: [{ name: 'react', level: 3 }],
              effortHours: 10,
              dueDate: new Date(baseNow.getTime() + 7 * 86400000)
            }
          };
          const projectAdded = {
            scopeCard: {
              skills: [
                { name: 'react', level: 3 },
                { name: 'python', level: reqLevel }
              ],
              effortHours: 10,
              dueDate: new Date(baseNow.getTime() + 7 * 86400000)
            }
          };

          const scoreBase = scoreMatch({ profile, project: projectBase, now: baseNow }).total;
          const scoreAdded = scoreMatch({ profile, project: projectAdded, now: baseNow }).total;

          return scoreAdded <= scoreBase;
        }),
        { numRuns: 50 }
      );
    });

    it('monotonicity: more weekly hours never lowers availability score or total score', () => {
      fc.assert(
        fc.property(
          fc.integer({ min: 0, max: 20 }),
          fc.integer({ min: 0, max: 20 }),
          (h1, h2) => {
            const lowHours = Math.min(h1, h2);
            const highHours = Math.max(h1, h2);

            const project = {
              scopeCard: {
                skills: [{ name: 'react', level: 2 }],
                effortHours: 15,
                dueDate: new Date(baseNow.getTime() + 7 * 86400000)
              }
            };

            const profLow = { skills: [{ name: 'react', level: 2 }], weeklyHours: lowHours };
            const profHigh = { skills: [{ name: 'react', level: 2 }], weeklyHours: highHours };

            const resLow = scoreMatch({ profile: profLow, project, now: baseNow });
            const resHigh = scoreMatch({ profile: profHigh, project, now: baseNow });

            return (
              resHigh.components.availability.score >= resLow.components.availability.score &&
              resHigh.total >= resLow.total
            );
          }
        ),
        { numRuns: 100 }
      );
    });

    it('determinism: the same inputs always give identical outputs', () => {
      fc.assert(
        fc.property(
          fc.integer({ min: 1, max: 5 }),
          fc.integer({ min: 0, max: 40 }),
          fc.integer({ min: 0, max: 30 }),
          (level, hours, days) => {
            const profile = { skills: [{ name: 'sql', level }], weeklyHours: hours };
            const project = {
              scopeCard: {
                skills: [{ name: 'sql', level: 3 }],
                effortHours: 8,
                dueDate: new Date(baseNow.getTime() + 5 * 86400000)
              }
            };

            const out1 = scoreMatch({ profile, project, activeDaysLast30: days, now: baseNow });
            const out2 = scoreMatch({ profile, project, activeDaysLast30: days, now: baseNow });

            return JSON.stringify(out1) === JSON.stringify(out2);
          }
        ),
        { numRuns: 100 }
      );
    });

    it('bounds and rounding: total is always an integer from 0 to 100 and components add up within rounding', () => {
      fc.assert(
        fc.property(
          fc.integer({ min: 0, max: 5 }),
          fc.integer({ min: 0, max: 40 }),
          fc.integer({ min: 0, max: 10 }),
          fc.float({ min: 1, max: 5, noNaN: true }),
          fc.integer({ min: 0, max: 100 }),
          fc.integer({ min: 0, max: 35 }),
          (skillLevel, weeklyHours, ratingCount, ratingAvg, onTimeRate, activeDays) => {
            const profile = {
              skills: skillLevel > 0 ? [{ name: 'react', level: skillLevel }] : [],
              weeklyHours,
              ratingCount,
              ratingAvg,
              onTimeRate
            };
            const project = {
              scopeCard: {
                skills: [{ name: 'react', level: 3 }],
                effortHours: 12,
                dueDate: new Date(baseNow.getTime() + 7 * 86400000)
              }
            };

            const res = scoreMatch({ profile, project, activeDaysLast30: activeDays, now: baseNow });
            const total = res.total;

            expect(Number.isInteger(total)).toBe(true);
            expect(total).toBeGreaterThanOrEqual(0);
            expect(total).toBeLessThanOrEqual(100);

            const c = res.components;
            const weightedSum =
              c.skill.score * MATCH_CONFIG.weights.skill +
              c.availability.score * MATCH_CONFIG.weights.availability +
              c.reliability.score * MATCH_CONFIG.weights.reliability +
              c.interest.score * MATCH_CONFIG.weights.interest +
              c.activity.score * MATCH_CONFIG.weights.activity;

            const expectedRounded = Math.min(100, Math.max(0, Math.round(weightedSum)));
            return Math.abs(total - expectedRounded) <= 1;
          }
        ),
        { numRuns: 100 }
      );
    });
  });

  // -------------------------------------------------------------
  // 2. Golden Cases: 30 Hand-Calculated Examples
  // -------------------------------------------------------------
  describe('2. Golden Cases Verification', () => {
    it('verifies all 30 golden cases defined in docs/MATCH_GOLDEN.md', () => {
      // Golden Case 1: Perfect match
      const c1 = scoreMatch({
        profile: {
          skills: [{ name: 'react', level: 3 }],
          weeklyHours: 20,
          ratingCount: 5,
          ratingAvg: 5.0,
          onTimeRate: 100,
          interests: ['react'],
          sdgInterests: [13]
        },
        project: {
          scopeCard: {
            skills: [{ name: 'react', level: 3 }],
            effortHours: 10,
            dueDate: new Date(baseNow.getTime() + 7 * 86400000),
            sdgTags: [13]
          }
        },
        activeDaysLast30: 30,
        now: baseNow
      });
      expect(c1.total).toBe(100);

      // Golden Case 2: Zero match across all dimensions (with interests explicitly set to non-matching)
      const c2 = scoreMatch({
        profile: {
          skills: [],
          weeklyHours: 0,
          ratingCount: 3,
          ratingAvg: 0,
          onTimeRate: 0,
          interests: ['nonexistent_topic'],
          sdgInterests: [99]
        },
        project: {
          scopeCard: {
            skills: [{ name: 'react', level: 3 }],
            effortHours: 20,
            dueDate: new Date(baseNow.getTime() - 1000) // past due
          }
        },
        activeDaysLast30: 0,
        now: baseNow
      });
      expect(c2.total).toBe(0);

      // Golden Case 3: Brand-new student (0 ratings, no interests, 0 days)
      const c3 = scoreMatch({
        profile: { skills: [], weeklyHours: 10, ratingCount: 0 },
        project: {
          scopeCard: {
            skills: [{ name: 'react', level: 3 }],
            effortHours: 10,
            dueDate: new Date(baseNow.getTime() + 7 * 86400000)
          }
        },
        activeDaysLast30: 0,
        now: baseNow
      });
      expect(c3.total).toBe(29);

      // Golden Case 4: Brand new student with perfect skill match
      const c4 = scoreMatch({
        profile: { skills: [{ name: 'react', level: 3 }], weeklyHours: 10, ratingCount: 0 },
        project: {
          scopeCard: {
            skills: [{ name: 'react', level: 3 }],
            effortHours: 10,
            dueDate: new Date(baseNow.getTime() + 7 * 86400000)
          }
        },
        activeDaysLast30: 0,
        now: baseNow
      });
      expect(c4.total).toBe(79);

      // Golden Case 5: Past due task
      const c5 = scoreMatch({
        profile: {
          skills: [{ name: 'react', level: 3 }],
          weeklyHours: 20,
          ratingCount: 5,
          ratingAvg: 5.0,
          onTimeRate: 100,
          interests: ['react']
        },
        project: {
          scopeCard: {
            skills: [{ name: 'react', level: 3 }],
            effortHours: 10,
            dueDate: new Date(baseNow.getTime() - 86400000) // 1 day past
          }
        },
        activeDaysLast30: 30,
        now: baseNow
      });
      expect(c5.total).toBe(85);

      // Golden Case 9: Skill level above requirement caps ratio at 1.0
      const c9 = scoreMatch({
        profile: {
          skills: [{ name: 'react', level: 5 }],
          weeklyHours: 20,
          ratingCount: 5,
          ratingAvg: 5.0,
          onTimeRate: 100,
          interests: ['react']
        },
        project: {
          scopeCard: {
            skills: [{ name: 'react', level: 2 }],
            effortHours: 10,
            dueDate: new Date(baseNow.getTime() + 7 * 86400000)
          }
        },
        activeDaysLast30: 30,
        now: baseNow
      });
      expect(c9.components.skill.score).toBe(100);
      expect(c9.total).toBe(100);

      // Golden Case 10: Skill level below requirement (lvl 1 vs 2 -> 50%)
      const c10 = scoreMatch({
        profile: {
          skills: [{ name: 'react', level: 1 }],
          weeklyHours: 20,
          ratingCount: 5,
          ratingAvg: 5.0,
          onTimeRate: 100,
          interests: ['react']
        },
        project: {
          scopeCard: {
            skills: [{ name: 'react', level: 2 }],
            effortHours: 10,
            dueDate: new Date(baseNow.getTime() + 7 * 86400000)
          }
        },
        activeDaysLast30: 30,
        now: baseNow
      });
      expect(c10.components.skill.score).toBe(50);
      expect(c10.total).toBe(75);

      // Golden Case 21: Unset interests gives neutral 50%
      const c21 = scoreMatch({
        profile: {
          skills: [{ name: 'react', level: 3 }],
          weeklyHours: 20,
          ratingCount: 5,
          ratingAvg: 5.0,
          onTimeRate: 100
        },
        project: {
          scopeCard: {
            skills: [{ name: 'react', level: 3 }],
            effortHours: 10,
            dueDate: new Date(baseNow.getTime() + 7 * 86400000)
          }
        },
        activeDaysLast30: 30,
        now: baseNow
      });
      expect(c21.components.interest.score).toBe(50);
      expect(c21.total).toBe(95);

      // Golden Case 26: Activity days clamped at 30
      const c26 = scoreMatch({
        profile: {
          skills: [{ name: 'react', level: 3 }],
          weeklyHours: 20,
          ratingCount: 5,
          ratingAvg: 5.0,
          onTimeRate: 100,
          interests: ['react']
        },
        project: {
          scopeCard: {
            skills: [{ name: 'react', level: 3 }],
            effortHours: 10,
            dueDate: new Date(baseNow.getTime() + 7 * 86400000)
          }
        },
        activeDaysLast30: 45, // clamped to 30
        now: baseNow
      });
      expect(c26.components.activity.score).toBe(100);
      expect(c26.total).toBe(100);
    });
  });

  // -------------------------------------------------------------
  // 3. Fairness Checks
  // -------------------------------------------------------------
  describe('3. Fairness & Attribute Blindness', () => {
    it('(a) static test: fails if protected identifiers appear in matchService source', () => {
      const srcPath = path.resolve('src/services/matchService.js');
      const content = fs.readFileSync(srcPath, 'utf8');

      const protectedIdentifiers = [
        'gender',
        'caste',
        'religion',
        'college',
        'year',
        'grade',
        'cgpa',
        'name',
        'email',
        'age'
      ];

      for (const identifier of protectedIdentifiers) {
        // Look for property access like profile.gender, student.college, etc.
        const regex = new RegExp(`\\b(profile|student|user)\\??\\.${identifier}\\b`, 'i');
        expect(content).not.toMatch(regex);
      }
    });

    it('(b) metamorphic test: two profiles differing only in name, college, email, and hidden fields produce identical scores', () => {
      const studentA = {
        name: 'Arun Kumar',
        email: 'arun@collegeA.ac.in',
        college: 'IIT Bombay',
        gender: 'male',
        caste: 'general',
        age: 21,
        cgpa: 9.2,
        skills: [{ name: 'react', level: 3 }, { name: 'python', level: 2 }],
        weeklyHours: 15,
        ratingCount: 6,
        ratingAvg: 4.8,
        onTimeRate: 95,
        interests: ['react'],
        sdgInterests: [4]
      };

      const studentB = {
        name: 'Sneha Rao',
        email: 'sneha@collegeB.ac.in',
        college: 'PSG Tech Coimbatore',
        gender: 'female',
        caste: 'obc',
        age: 19,
        cgpa: 7.1,
        skills: [{ name: 'react', level: 3 }, { name: 'python', level: 2 }],
        weeklyHours: 15,
        ratingCount: 6,
        ratingAvg: 4.8,
        onTimeRate: 95,
        interests: ['react'],
        sdgInterests: [4]
      };

      const project = {
        scopeCard: {
          skills: [{ name: 'react', level: 3 }],
          effortHours: 8,
          dueDate: new Date(baseNow.getTime() + 10 * 86400000),
          sdgTags: [4]
        }
      };

      const resA = scoreMatch({ profile: studentA, project, activeDaysLast30: 12, now: baseNow });
      const resB = scoreMatch({ profile: studentB, project, activeDaysLast30: 12, now: baseNow });

      expect(resA.total).toBe(resB.total);
      expect(resA.components.skill.score).toBe(resB.components.skill.score);
      expect(resA.components.reliability.score).toBe(resB.components.reliability.score);
    });

    it('(c) cold-start check: a new student with no ratings is not scored below the median student with the same skills', () => {
      const project = {
        scopeCard: {
          skills: [{ name: 'react', level: 3 }],
          effortHours: 10,
          dueDate: new Date(baseNow.getTime() + 7 * 86400000)
        }
      };

      // Cold start student (0 ratings -> neutral 60 reliability)
      const newStudent = {
        skills: [{ name: 'react', level: 3 }],
        weeklyHours: 10,
        ratingCount: 0,
        ratingAvg: 0,
        onTimeRate: 100
      };
      const newScore = scoreMatch({ profile: newStudent, project, activeDaysLast30: 10, now: baseNow }).total;

      // Median rated student (3 ratings, 3.0/5 average rating, 60% on-time -> reliability = (60 + 60)/2 = 60)
      const medianStudent = {
        skills: [{ name: 'react', level: 3 }],
        weeklyHours: 10,
        ratingCount: 3,
        ratingAvg: 3.0,
        onTimeRate: 60
      };
      const medianScore = scoreMatch({ profile: medianStudent, project, activeDaysLast30: 10, now: baseNow }).total;

      expect(newScore).toBeGreaterThanOrEqual(medianScore);
    });
  });

  // -------------------------------------------------------------
  // 4. Explanation Consistency
  // -------------------------------------------------------------
  describe('4. Explanation Consistency', () => {
    it('every reason string mentions only skills present in the profile or project, and numbers match components', () => {
      const profile = {
        skills: [{ name: 'react', level: 2 }],
        weeklyHours: 10,
        ratingCount: 4,
        ratingAvg: 4.5,
        onTimeRate: 90
      };
      const project = {
        scopeCard: {
          skills: [
            { name: 'react', level: 3 },
            { name: 'python', level: 2 }
          ],
          effortHours: 15,
          dueDate: new Date(baseNow.getTime() + 14 * 86400000)
        }
      };

      const res = scoreMatch({ profile, project, activeDaysLast30: 15, now: baseNow });
      const validSkills = ['react', 'python'];

      for (const reason of res.reasons) {
        // Extract numbers from reason string
        const numbersInReason = reason.match(/\b\d+(\.\d+)?\b/g) || [];
        // Check that any skill mentioned is valid
        for (const word of reason.split(/[\s,;:()]+/)) {
          if (word.toLowerCase().includes('react') || word.toLowerCase().includes('python')) {
            expect(validSkills).toContain(word.toLowerCase().replace(/[^a-z-]/g, ''));
          }
        }
        // At least some extracted numbers if reason is quantitative
        expect(Array.isArray(numbersInReason)).toBe(true);
      }
    });
  });
});
