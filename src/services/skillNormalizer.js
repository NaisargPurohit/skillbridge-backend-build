import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SKILLS, isValidSkillSlug } from '../config/skills.js';
import { generate } from './llm/llmClient.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

let cachedAliases = null;

export const getSkillAliases = () => {
  if (!cachedAliases) {
    const filePath = path.resolve(ROOT, 'src/config/skillAliases.json');
    if (fs.existsSync(filePath)) {
      cachedAliases = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    } else {
      cachedAliases = {};
    }
  }
  return cachedAliases;
};

export const normalizeSkillSync = (inputSkill = '') => {
  if (!inputSkill || typeof inputSkill !== 'string') return null;
  const clean = inputSkill.toLowerCase().trim().replace(/_/g, '-');
  if (isValidSkillSlug(clean)) return clean;

  for (const s of SKILLS) {
    if (s.label.toLowerCase() === clean) return s.slug;
  }

  const aliases = getSkillAliases();
  for (const [slug, aliasList] of Object.entries(aliases)) {
    if (aliasList.some((alias) => alias.toLowerCase() === clean)) {
      return slug;
    }
  }

  let bestSlug = null;
  let bestScore = 0;
  for (const s of SKILLS) {
    const score = Math.max(similarityScore(clean, s.slug), similarityScore(clean, s.label.toLowerCase()));
    if (score > bestScore) {
      bestScore = score;
      bestSlug = s.slug;
    }
  }
  return bestScore >= 0.75 ? bestSlug : null;
};
export const levenshteinDistance = (a = '', b = '') => {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));

  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1];
      } else {
        dp[i][j] = 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
      }
    }
  }
  return dp[m][n];
};

export const similarityScore = (strA = '', strB = '') => {
  const a = strA.toLowerCase().trim();
  const b = strB.toLowerCase().trim();
  if (a === b) return 1.0;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1.0;
  const dist = levenshteinDistance(a, b);
  return Number((1 - dist / maxLen).toFixed(4));
};

/**
 * Normalizes an arbitrary skill string to canonical SkillBridge skill vocabulary.
 * Strategy:
 * 1. Exact match on canonical slug or label.
 * 2. Alias dictionary lookup (config/skillAliases.json).
 * 3. Fuzzy matching via Levenshtein distance (threshold >= 0.75).
 * 4. Optional fallback to LLM when SKILL_NORMALIZER_LLM=true.
 *
 * @param {string} inputSkill
 * @param {Object} [options={}]
 * @returns {Promise<{ normalized: string|null, confidence: number, strategy: 'exact'|'alias'|'fuzzy'|'llm'|'none' }>}
 */
export const normalizeSkill = async (inputSkill = '', options = {}) => {
  if (!inputSkill || typeof inputSkill !== 'string') {
    return { normalized: null, confidence: 0, strategy: 'none' };
  }

  const clean = inputSkill.toLowerCase().trim().replace(/_/g, '-');

  // 1. Exact Match
  if (isValidSkillSlug(clean)) {
    return { normalized: clean, confidence: 1.0, strategy: 'exact' };
  }

  for (const s of SKILLS) {
    if (s.label.toLowerCase() === clean) {
      return { normalized: s.slug, confidence: 1.0, strategy: 'exact' };
    }
  }

  // 2. Alias Dictionary Lookup
  const aliases = getSkillAliases();
  for (const [slug, aliasList] of Object.entries(aliases)) {
    if (aliasList.some((alias) => alias.toLowerCase() === clean)) {
      return { normalized: slug, confidence: 0.95, strategy: 'alias' };
    }
  }

  // 3. Fuzzy String Matching
  let bestSlug = null;
  let bestScore = 0;

  for (const s of SKILLS) {
    const slugScore = similarityScore(clean, s.slug);
    const labelScore = similarityScore(clean, s.label.toLowerCase());
    const score = Math.max(slugScore, labelScore);

    if (score > bestScore) {
      bestScore = score;
      bestSlug = s.slug;
    }
  }

  if (bestScore >= 0.75 && bestSlug) {
    return { normalized: bestSlug, confidence: bestScore, strategy: 'fuzzy' };
  }

  // 4. Optional LLM Normalization Fallback
  if (process.env.SKILL_NORMALIZER_LLM === 'true' && options.allowLlm !== false) {
    try {
      const prompt = `Map the input skill "${clean}" to the closest canonical slug from this list: ${SKILLS.map((s) => s.slug).join(', ')}. Return ONLY the canonical slug or "UNKNOWN".`;
      const res = await generate({
        task: 'general',
        system: 'You are an accurate skill normalizer.',
        messages: [{ role: 'user', content: prompt }],
      });
      const candidate = res.text?.trim().toLowerCase();
      if (candidate && isValidSkillSlug(candidate)) {
        return { normalized: candidate, confidence: 0.85, strategy: 'llm' };
      }
    } catch {
      // Non-fatal LLM failure
    }
  }

  return { normalized: null, confidence: 0, strategy: 'none' };
};

export default {
  normalizeSkill,
  getSkillAliases,
  similarityScore,
};
