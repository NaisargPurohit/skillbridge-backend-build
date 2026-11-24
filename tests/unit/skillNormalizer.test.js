import { normalizeSkill, normalizeSkillSync, similarityScore } from '../../src/services/skillNormalizer.js';

describe('Unit: Skill Normalizer Service (Prompt A4)', () => {
  test('normalizes canonical slugs and labels with exact match strategy', async () => {
    const res1 = await normalizeSkill('figma');
    expect(res1.normalized).toBe('figma');
    expect(res1.strategy).toBe('exact');
    expect(res1.confidence).toBe(1.0);

    const res2 = await normalizeSkill('UI/UX Design');
    expect(res2.normalized).toBe('ui-ux-design');
    expect(res2.strategy).toBe('exact');
  });

  test('normalizes common aliases via alias dictionary', async () => {
    const res = await normalizeSkill('react development');
    expect(res.normalized).toBe('react');
    expect(res.strategy).toBe('alias');
    expect(res.confidence).toBeGreaterThanOrEqual(0.9);
  });

  test('normalizes minor typos via fuzzy string similarity', async () => {
    const res = await normalizeSkill('pythn'); // typo for python
    expect(res.normalized).toBe('python');
    expect(res.strategy).toBe('fuzzy');
    expect(res.confidence).toBeGreaterThanOrEqual(0.75);
  });

  test('returns null for unknown nonsense skills without crashing', async () => {
    const res = await normalizeSkill('totally_made_up_skill_xyz_123');
    expect(res.normalized).toBeNull();
    expect(res.strategy).toBe('none');
  });

  test('normalizeSkillSync returns matching canonical slug synchronously', () => {
    expect(normalizeSkillSync('figma')).toBe('figma');
    expect(normalizeSkillSync('UI/UX Design')).toBe('ui-ux-design');
    expect(normalizeSkillSync('pythn')).toBe('python');
    expect(normalizeSkillSync('unknown_skill')).toBeNull();
  });

  test('similarityScore computes normalized distance correctly', () => {
    expect(similarityScore('react', 'react')).toBe(1.0);
    expect(similarityScore('react', 'reac')).toBeGreaterThanOrEqual(0.8);
    expect(similarityScore('react', 'completely_different')).toBeLessThan(0.3);
  });
});
