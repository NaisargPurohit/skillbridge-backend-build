import { scoreMatch } from './matchService.js';
import { generate } from './llm/llmClient.js';
import { wrapUserText } from '../utils/promptSafety.js';

/**
 * Extracts every number from a string or object.
 *
 * @param {string|Object} input
 * @returns {Set<number>}
 */
export const extractNumbers = (input = '') => {
  const str = typeof input === 'string' ? input : JSON.stringify(input);
  const matches = str.match(/\b\d+(?:\.\d+)?\b/g) || [];
  return new Set(matches.map(Number));
};

/**
 * Checks whether two sets of numbers are equal.
 *
 * @param {Set<number>} setA
 * @param {Set<number>} setB
 * @returns {boolean}
 */
export const setsAreEqual = (setA, setB) => {
  if (setA.size !== setB.size) return false;
  for (const item of setA) {
    if (!setB.has(item)) return false;
  }
  return true;
};

/**
 * Builds deterministic fallback template text for match explanation.
 *
 * @param {Object} result - Result from scoreMatch
 * @param {Object} project - Project data
 * @returns {string}
 */
export const buildTemplateText = (result, project = {}) => {
  const title = project?.title || project?.scopeCard?.title || 'this project';
  const total = result?.total ?? 0;
  const topReason =
    result?.reasons && result.reasons.length > 0 ? result.reasons[0] : 'Matches your profile requirements';
  return `You have an overall match score of ${total}% for ${title}. ${topReason}.`;
};

/**
 * Simulates how a student profile can improve their match score for a given project.
 * For each missing or low skill, re-runs scoreMatch on a copy of the profile with that skill
 * raised to the required level and reports the exact point gain.
 * Also simulates raising weeklyHours when availability is below requirements.
 *
 * @param {Object} profile - Student profile
 * @param {Object} project - Project / Scope Clarity Card
 * @param {Object} [options={}]
 * @returns {Array<Object>} Up to 3 suggestions sorted by gain descending
 */
export const howToImprove = (profile = {}, project = {}, options = {}) => {
  const clockNow = options.now || null;
  const activeDaysLast30 = options.activeDaysLast30 || 0;

  // Base score
  const baseResult = scoreMatch({
    profile,
    project,
    activeDaysLast30,
    now: clockNow,
  });
  const baseTotal = baseResult.total;

  const suggestions = [];

  // 1. Missing or low skills simulation
  const requiredSkills = project?.scopeCard?.skills || project?.skills || [];
  const studentSkills = profile?.skills || [];

  const studentSkillsMap = new Map();
  for (const s of studentSkills) {
    if (s && s.name) {
      studentSkillsMap.set(String(s.name).trim().toLowerCase(), Number(s.level) || 0);
    }
  }

  for (const req of requiredSkills) {
    if (!req || !req.name) continue;
    const reqName = String(req.name).trim();
    const normalizedName = reqName.toLowerCase();
    const reqLevel = Math.max(1, Number(req.level) || 1);
    const currentLevel = studentSkillsMap.get(normalizedName) || 0;

    if (currentLevel < reqLevel) {
      // Re-run scoreMatch on a copy of the profile with that skill raised to the required level
      const updatedSkills = studentSkills.map((s) => {
        if (s.name.trim().toLowerCase() === normalizedName) {
          return { ...s, level: reqLevel };
        }
        return { ...s };
      });
      if (currentLevel === 0) {
        updatedSkills.push({ name: reqName, level: reqLevel });
      }

      const simulatedProfile = {
        ...profile,
        skills: updatedSkills,
      };

      const simResult = scoreMatch({
        profile: simulatedProfile,
        project,
        activeDaysLast30,
        now: clockNow,
      });

      const gain = simResult.total - baseTotal;
      if (gain > 0) {
        suggestions.push({
          action: 'add_skill',
          skill: reqName,
          toLevel: reqLevel,
          gain,
        });
      }
    }
  }

  // 2. Availability simulation (raising weeklyHours when availability is below requirements)
  const availDetails = baseResult.components?.availability?.details;
  const requiredWeeklyHours = availDetails?.requiredWeeklyHours || 0;
  const currentWeeklyHours = profile?.weeklyHours || 0;

  if (requiredWeeklyHours > currentWeeklyHours && !availDetails?.pastDue) {
    const targetHours = Math.min(40, Math.ceil(requiredWeeklyHours));
    if (targetHours > currentWeeklyHours) {
      const simulatedProfile = {
        ...profile,
        weeklyHours: targetHours,
      };

      const simResult = scoreMatch({
        profile: simulatedProfile,
        project,
        activeDaysLast30,
        now: clockNow,
      });

      const gain = simResult.total - baseTotal;
      if (gain > 0) {
        suggestions.push({
          action: 'increase_availability',
          weeklyHours: targetHours,
          toHours: targetHours,
          gain,
        });
      }
    }
  }

  // Sort by gain descending
  suggestions.sort((a, b) => b.gain - a.gain);

  return suggestions.slice(0, 3);
};

/**
 * Rephrases the match explanation in a warm, encouraging tone using LLM gateway with strict number guard.
 * Extracts every number from the LLM output; if the set differs from the numbers in the input template,
 * discards the output and falls back to template text.
 *
 * @param {Object} result - Result from scoreMatch
 * @param {Object} project - Project data
 * @param {Object} [options={}]
 * @returns {Promise<{ text: string, textSource: 'ai'|'template' }>}
 */
export const friendlyText = async (result, project = {}, options = {}) => {
  const template = buildTemplateText(result, project);
  const inputNumbers = extractNumbers(template);

  try {
    const system = `You are a helpful campus mentor on SkillBridge.
Rephrase the provided match summary in an encouraging, 2-3 sentence tone.
CRITICAL MANDATORY RULE: You must NEVER invent, add, delete, or change any numbers. Every number present in your reply must exactly match the numbers in the input summary.`;

    const messages = [
      {
        role: 'user',
        content: wrapUserText(`Input summary: ${template}`),
      },
    ];

    const aiRes = await generate({
      task: 'match_explanation',
      system,
      messages,
      userId: options.userId ? options.userId.toString() : null,
      providerOverride: options.providerOverride || null,
      promptVersion: '1.0.0',
    });

    const aiText = aiRes.text;
    const outputNumbers = extractNumbers(aiText);

    // Number guard: set of numbers in output MUST equal set of numbers in input
    if (!setsAreEqual(inputNumbers, outputNumbers)) {
      return {
        text: template,
        textSource: 'template',
      };
    }

    return {
      text: aiText,
      textSource: 'ai',
    };
  } catch {
    return {
      text: template,
      textSource: 'template',
    };
  }
};

export default {
  howToImprove,
  friendlyText,
  buildTemplateText,
  extractNumbers,
  setsAreEqual,
};
