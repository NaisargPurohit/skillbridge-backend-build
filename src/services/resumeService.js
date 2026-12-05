import { AppError } from '../utils/errors.js';
import { SKILLS } from '../config/skills.js';
import { Organisation } from '../models/Organisation.js';
import passportService from './passportService.js';
import { generate } from './llm/llmClient.js';
import resumePrompt from '../prompts/resume.v1.js';

export const DISCLAIMER =
  'Draft based on your verified SkillBridge work. Review before using.';

const KNOWN_EXTERNAL_ORGS = [
  'google',
  'microsoft',
  'amazon',
  'meta',
  'apple',
  'netflix',
  'techcorp',
  'campus club',
];

/**
 * Builds the structured facts list from verified passport data.
 *
 * @param {Object} passport
 * @returns {Object} factsUsed
 */
export const buildFacts = (passport = {}) => {
  const skills = (passport.skills || []).map((s) => (typeof s === 'string' ? s : s.name));
  const completedTasks = (passport.completedTasks || passport.tasks || []).map(
    (t) => t.title || 'Task'
  );
  const organisations = [
    ...new Set(
      (passport.completedTasks || passport.tasks || [])
        .map((t) => t.organisation || t.organisationName)
        .filter(Boolean)
    ),
  ];
  const hours = passport.totals?.hours ?? 0;
  const badges = passport.badges || [];
  const taskCount = passport.totals?.tasks ?? completedTasks.length;

  return {
    skills,
    completedTasks,
    organisations,
    hours,
    taskCount,
    badges,
  };
};

/**
 * Extracts all allowed numbers from the facts list.
 *
 * @param {Object} facts
 * @returns {Set<number>}
 */
export const getAllowedNumbers = (facts = {}) => {
  const allowed = new Set();
  if (typeof facts.hours === 'number') allowed.add(facts.hours);
  if (typeof facts.taskCount === 'number') allowed.add(facts.taskCount);

  const textSources = [
    ...(facts.completedTasks || []),
    ...(facts.organisations || []),
    ...(facts.skills || []),
    ...(facts.badges || []),
  ];

  for (const item of textSources) {
    const matches = String(item).match(/\b\d+(?:\.\d+)?\b/g);
    if (matches) {
      matches.forEach((m) => allowed.add(Number(m)));
    }
  }

  return allowed;
};

/**
 * Builds deterministic bullet-point template draft for resume.
 *
 * @param {Object} facts
 * @returns {string}
 */
export const buildResumeTemplate = (facts = {}) => {
  const orgs = facts.organisations.join(', ') || 'verified campus organisations';
  const taskCount = facts.taskCount;
  const hours = facts.hours;
  const skills = facts.skills.join(', ');
  const titles = facts.completedTasks.slice(0, 3).join(', ');

  const bullets = [
    `Completed ${taskCount} verified project${taskCount === 1 ? '' : 's'} for ${orgs} on SkillBridge.`,
    `Contributed approximately ${hours} estimated hours applying skills in ${skills}.`,
  ];

  if (titles) {
    bullets.push(`Delivered verified work including: ${titles}.`);
  }

  if (facts.badges && facts.badges.length > 0) {
    bullets.push(`Earned platform badges: ${facts.badges.join(', ')}.`);
  }

  return bullets.map((b) => `• ${b}`).join('\n');
};

/**
 * Builds deterministic short-paragraph template draft for LinkedIn.
 *
 * @param {Object} facts
 * @returns {string}
 */
export const buildLinkedInTemplate = (facts = {}) => {
  const orgs = facts.organisations.join(', ') || 'campus organisations';
  const taskCount = facts.taskCount;
  const hours = facts.hours;
  const skills = facts.skills.join(', ');
  const titles = facts.completedTasks.slice(0, 2).join(' and ');

  let text = `Proud to share my verified micro-work milestone on SkillBridge! I have completed ${taskCount} verified project${taskCount === 1 ? '' : 's'} with ${orgs}, contributing approximately ${hours} estimated hours. Throughout this journey, I applied skills in ${skills}.`;

  if (titles) {
    text += ` My delivered work includes ${titles}.`;
  }

  return text;
};

/**
 * Guard: every number, organisation name and skill in the polished output must appear in the facts list.
 *
 * @param {string} text
 * @param {Object} facts
 * @param {Array<string>} [knownOrganisations=[]]
 * @returns {{ valid: boolean, reason?: string }}
 */
export const validateGuard = (text = '', facts = {}, knownOrganisations = []) => {
  if (!text || typeof text !== 'string') {
    return { valid: false, reason: 'Empty or invalid text' };
  }

  // 1. Numbers check
  const allowedNumbers = getAllowedNumbers(facts);
  const foundNumbers = text.match(/\b\d+(?:\.\d+)?\b/g) || [];
  for (const rawNum of foundNumbers) {
    const num = Number(rawNum);
    if (!allowedNumbers.has(num)) {
      return { valid: false, reason: `Invented number: ${num}` };
    }
  }

  // 2. Organisation check
  const allowedOrgs = new Set(facts.organisations.map((o) => o.toLowerCase().trim()));
  const allOrgsToCheck = new Set([
    ...knownOrganisations.map((o) => o.toLowerCase().trim()),
    ...KNOWN_EXTERNAL_ORGS,
  ]);

  for (const org of allOrgsToCheck) {
    if (!allowedOrgs.has(org)) {
      const pattern = `\\b${org.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`;
      if (new RegExp(pattern, 'i').test(text)) {
        return { valid: false, reason: `Invented organisation: ${org}` };
      }
    }
  }

  // 3. Skills check
  const allowedSkills = new Set(facts.skills.map((s) => s.toLowerCase().trim()));
  for (const s of SKILLS) {
    const slug = s.slug.toLowerCase().trim();
    const label = s.label.toLowerCase().trim();

    if (!allowedSkills.has(slug) && !allowedSkills.has(label)) {
      const slugPattern = `\\b${slug.replace(/-/g, '[-\\s]')}\\b`;
      const labelPattern = `\\b${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`;

      if (new RegExp(slugPattern, 'i').test(text) || new RegExp(labelPattern, 'i').test(text)) {
        return { valid: false, reason: `Invented skill: ${s.slug}` };
      }
    }
  }

  return { valid: true };
};

/**
 * Orchestrates resume or LinkedIn draft generation from verified Impact Passport data.
 *
 * @param {string} userId
 * @param {Object} options
 * @param {'resume'|'linkedin'} options.style
 * @param {Object} [options.providerOverride=null]
 * @returns {Promise<{ draft: string, factsUsed: Object, source: 'ai'|'template', disclaimer: string }>}
 */
export const generateDraft = async (userId, options = {}) => {
  const { style = 'resume', providerOverride = null } = options;

  const passport = await passportService.build(userId);
  if (!passport.completedTasks || passport.completedTasks.length === 0) {
    throw new AppError(
      409,
      'NO_VERIFIED_WORK',
      'No verified completed tasks found on SkillBridge. Complete a project to generate your resume or LinkedIn draft.'
    );
  }

  const factsUsed = buildFacts(passport);

  // Generate deterministic template draft first
  const templateDraft =
    style === 'linkedin' ? buildLinkedInTemplate(factsUsed) : buildResumeTemplate(factsUsed);

  // Gather known organisations from DB for guard checking
  let knownOrganisations = [];
  try {
    const dbOrgs = await Organisation.find({}).select('name').lean();
    knownOrganisations = dbOrgs.map((o) => o.name).filter(Boolean);
  } catch {
    // Non-fatal if DB query fails in testing environments
  }

  try {
    const prompt = resumePrompt.build({
      style,
      facts: factsUsed,
      template: templateDraft,
    });

    const aiRes = await generate({
      task: 'resume',
      system: prompt.system,
      messages: prompt.messages,
      userId: userId ? userId.toString() : null,
      providerOverride,
      promptVersion: resumePrompt.version,
    });

    if (aiRes.fallback) {
      return {
        draft: templateDraft,
        factsUsed,
        source: 'template',
        disclaimer: DISCLAIMER,
      };
    }

    const polishedText = aiRes.text?.trim() || '';
    const guardResult = validateGuard(polishedText, factsUsed, knownOrganisations);

    if (!guardResult.valid) {
      return {
        draft: templateDraft,
        factsUsed,
        source: 'template',
        disclaimer: DISCLAIMER,
      };
    }

    return {
      draft: polishedText,
      factsUsed,
      source: 'ai',
      disclaimer: DISCLAIMER,
    };
  } catch {
    return {
      draft: templateDraft,
      factsUsed,
      source: 'template',
      disclaimer: DISCLAIMER,
    };
  }
};

export default {
  DISCLAIMER,
  buildFacts,
  getAllowedNumbers,
  buildResumeTemplate,
  buildLinkedInTemplate,
  validateGuard,
  generateDraft,
};

