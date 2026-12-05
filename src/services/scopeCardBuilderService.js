import { SKILLS, isValidSkillSlug } from '../config/skills.js';
import { normalizeSkillSync } from './skillNormalizer.js';
import { draftProjectSchema } from '../validators/projectValidators.js';
import { generate } from './llm/llmClient.js';
import scopeCardPrompt from '../prompts/scopeCard.v1.js';

/**
 * Strips HTML tags from text.
 *
 * @param {string} str
 * @returns {string}
 */
export const stripHtml = (str = '') => {
  if (typeof str !== 'string') return '';
  return str.replace(/<[^>]*>/g, '').trim();
};

/**
 * Normalizes and filters skills against the controlled vocabulary.
 * Unknown skills are dropped and returned in droppedSkills.
 *
 * @param {Array<Object|string>} rawSkills
 * @returns {{ validSkills: Array<{ name: string, level: number, weight: number }>, droppedSkills: string[] }}
 */
export const filterSkills = (rawSkills = []) => {
  const validSkills = [];
  const droppedSkills = [];

  if (!Array.isArray(rawSkills)) {
    return { validSkills, droppedSkills };
  }

  for (const item of rawSkills) {
    let name = '';
    let level = 1;
    let weight = 1;

    if (typeof item === 'string') {
      name = item.trim().toLowerCase();
    } else if (item && typeof item === 'object') {
      name = String(item.name || item.slug || '').trim().toLowerCase();
      level = Math.max(1, Math.min(5, Number(item.level) || 1));
      weight = Math.max(1, Math.min(3, Number(item.weight) || 1));
    }

    if (!name) continue;

    // Check if name matches a canonical slug
    if (isValidSkillSlug(name)) {
      validSkills.push({ name, level, weight });
      continue;
    }

    // Check if name matches a label in SKILLS (e.g. "UI/UX Design" -> "ui-ux-design")
    const matchByLabel = SKILLS.find((s) => s.label.toLowerCase() === name.toLowerCase());
    if (matchByLabel) {
      validSkills.push({ name: matchByLabel.slug, level, weight });
      continue;
    }

    // Attempt alias or fuzzy normalisation before dropping
    const norm = normalizeSkillSync(name);
    if (norm) {
      validSkills.push({ name: norm, level, weight });
      continue;
    }

    // Unknown skill: drop and list
    droppedSkills.push(name);
  }

  return {
    validSkills: validSkills.slice(0, 6),
    droppedSkills,
  };
};

/**
 * Identifies fields that the text did not state and must be provided by the requester.
 *
 * @param {Object} card
 * @returns {string[]}
 */
export const calculateNeedsInput = (card = {}) => {
  const needsInput = [];

  if (!card.title || !String(card.title).trim()) {
    needsInput.push('title');
  }

  if (!card.deliverable || !String(card.deliverable).trim()) {
    needsInput.push('deliverable');
  }

  if (!Array.isArray(card.acceptanceCriteria) || card.acceptanceCriteria.length === 0) {
    needsInput.push('acceptanceCriteria');
  }

  if (!Array.isArray(card.skills) || card.skills.length === 0) {
    needsInput.push('skills');
  }

  if (card.effortHours === null || card.effortHours === undefined) {
    needsInput.push('effortHours');
  }

  if (!card.dueDate) {
    needsInput.push('dueDate');
  }

  if (!card.compensation) {
    needsInput.push('compensation');
  }

  if (card.amountInr === null || card.amountInr === undefined) {
    needsInput.push('amountInr');
  }

  if (card.revisionLimit === null || card.revisionLimit === undefined) {
    needsInput.push('revisionLimit');
  }

  return needsInput;
};

/**
 * Heuristic extractor that parses rough text using regular expressions and keyword matching.
 * Used as deterministic fallback when AI gateway fails or returns invalid JSON.
 *
 * @param {string} text
 * @returns {{ card: Object, needsInput: string[], droppedSkills: string[], source: 'heuristic' }}
 */
export const heuristicExtractor = (text = '') => {
  const clean = stripHtml(text);

  // 1. Title: first line or sentence up to 80 chars
  let title = '';
  const firstLine = clean.split('\n')[0] || '';
  const firstSentence = firstLine.split(/[.?!]/)[0] || '';
  title = firstSentence.trim().slice(0, 80);

  // 2. Deliverable heuristic
  let deliverable = '';
  const deliverableMatch = clean.match(/(?:deliverable|deliverables|output|create|build|design)[:\s]+([^.\n]+)/i);
  if (deliverableMatch) {
    deliverable = deliverableMatch[1].trim().slice(0, 200);
  } else {
    deliverable = title;
  }

  // 3. Effort hours heuristic: e.g. "15 hours" or "10 hrs"
  let effortHours = null;
  const hoursMatch = clean.match(/\b(\d{1,2})\s*(?:hours?|hrs?|h)\b/i);
  if (hoursMatch) {
    const val = parseInt(hoursMatch[1], 10);
    if (val >= 1 && val <= 40) {
      effortHours = val;
    }
  }

  // 4. Due date heuristic: e.g. "due 2026-12-01" or "by 2026-11-30"
  let dueDate = null;
  const dateMatch = clean.match(/\b(?:due|by|deadline)[:\s]+(\d{4}-\d{2}-\d{2})\b/i);
  if (dateMatch) {
    const parsed = new Date(dateMatch[1]);
    if (!isNaN(parsed.getTime())) {
      dueDate = parsed.toISOString();
    }
  }

  // 5. Compensation heuristic
  let compensation = null;
  let amountInr = null;
  if (/\b(?:paid|stipend)\b/i.test(clean)) {
    compensation = 'paid';
    const amountMatch = clean.match(/(?:inr|rs\.?|₹)\s*(\d+)/i) || clean.match(/(\d+)\s*(?:inr|rupees)/i);
    if (amountMatch) {
      amountInr = parseInt(amountMatch[1], 10);
    }
  } else if (/\b(?:volunteer|unpaid)\b/i.test(clean)) {
    compensation = 'volunteer';
  }

  // 6. Revision limit heuristic
  let revisionLimit = null;
  const revMatch = clean.match(/\b(\d)\s*revisions?\b/i);
  if (revMatch) {
    const rVal = parseInt(revMatch[1], 10);
    if (rVal >= 0 && rVal <= 3) {
      revisionLimit = rVal;
    }
  }

  // 7. Skills keyword match against controlled vocabulary
  const matchedSkills = [];
  const textLower = clean.toLowerCase();
  for (const s of SKILLS) {
    const slugPattern = `\\b${s.slug.replace(/-/g, '[-\\s]')}\\b`;
    const labelPattern = `\\b${s.label.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`;

    if (new RegExp(slugPattern, 'i').test(textLower) || new RegExp(labelPattern, 'i').test(textLower)) {
      matchedSkills.push({ name: s.slug, level: 1, weight: 1 });
      if (matchedSkills.length === 6) break;
    }
  }

  const card = {
    title: title || '',
    summary: clean.slice(0, 300),
    deliverable: deliverable || '',
    acceptanceCriteria: deliverable ? [`Complete ${deliverable}`] : [],
    skills: matchedSkills,
    effortHours,
    dueDate,
    compensation,
    amountInr,
    revisionLimit,
    sdgTags: [],
  };

  const needsInput = calculateNeedsInput(card);

  return {
    card,
    needsInput,
    droppedSkills: [],
    source: 'heuristic',
  };
};

/**
 * Builds a draft Scope Clarity Card from a requester's paragraph.
 * Strips HTML, calls LLM gateway asking for JSON, filters skills, validates schema,
 * and falls back to heuristic extractor on AI failure or malformed JSON.
 *
 * @param {string} text
 * @param {Object} [options={}]
 * @returns {Promise<{ card: Object, needsInput: string[], droppedSkills: string[], source: 'ai'|'heuristic' }>}
 */
export const buildScopeCard = async (text = '', options = {}) => {
  const sanitizedText = stripHtml(text);

  // 1. Build versioned prompt
  const { system, messages, version } = scopeCardPrompt.build({
    text: sanitizedText,
  });

  try {
    const aiRes = await generate({
      task: 'scope_card',
      system,
      messages,
      userId: options.userId ? options.userId.toString() : null,
      providerOverride: options.providerOverride || null,
      json: true,
      promptVersion: version,
      maxTokens: 600,
    });

    if (aiRes.fallback) {
      return heuristicExtractor(sanitizedText);
    }

    let rawParsed;
    try {
      rawParsed = typeof aiRes.text === 'string' ? JSON.parse(aiRes.text) : aiRes.text;
    } catch {
      // Malformed JSON from AI: fallback to heuristic
      return heuristicExtractor(sanitizedText);
    }

    if (!rawParsed || typeof rawParsed !== 'object') {
      return heuristicExtractor(sanitizedText);
    }

    // Filter skills against controlled vocabulary
    const { validSkills, droppedSkills } = filterSkills(rawParsed.skills || rawParsed.scopeCard?.skills || []);

    const candidateCard = {
      title: String(rawParsed.title || rawParsed.scopeCard?.title || '').slice(0, 100),
      summary: String(rawParsed.summary || rawParsed.scopeCard?.summary || '').slice(0, 400),
      deliverable: String(rawParsed.deliverable || rawParsed.scopeCard?.deliverable || '').slice(0, 300),
      acceptanceCriteria: Array.isArray(rawParsed.acceptanceCriteria || rawParsed.scopeCard?.acceptanceCriteria)
        ? (rawParsed.acceptanceCriteria || rawParsed.scopeCard?.acceptanceCriteria).slice(0, 5)
        : [],
      skills: validSkills,
      effortHours:
        typeof rawParsed.effortHours === 'number' && rawParsed.effortHours >= 1 && rawParsed.effortHours <= 40
          ? rawParsed.effortHours
          : null,
      dueDate: rawParsed.dueDate ? new Date(rawParsed.dueDate).toISOString() : null,
      amountInr: typeof rawParsed.amountInr === 'number' && rawParsed.amountInr > 0 ? rawParsed.amountInr : null,
      sdgTags: Array.isArray(rawParsed.sdgTags) ? rawParsed.sdgTags.slice(0, 5) : [],
    };

    if (['paid', 'volunteer'].includes(rawParsed.compensation)) {
      candidateCard.compensation = rawParsed.compensation;
    } else {
      candidateCard.compensation = null;
    }

    if (
      typeof rawParsed.revisionLimit === 'number' &&
      rawParsed.revisionLimit >= 0 &&
      rawParsed.revisionLimit <= 3
    ) {
      candidateCard.revisionLimit = rawParsed.revisionLimit;
    } else {
      candidateCard.revisionLimit = null;
    }

    // Validate with zod draftProjectSchema (omitting null values for fields that are optional but not nullable)
    const validationCopy = { ...candidateCard };
    if (validationCopy.compensation === null) delete validationCopy.compensation;
    if (validationCopy.revisionLimit === null) delete validationCopy.revisionLimit;

    const parseResult = draftProjectSchema.safeParse(validationCopy);
    if (!parseResult.success) {
      return heuristicExtractor(sanitizedText);
    }

    const needsInput = calculateNeedsInput(candidateCard);

    return {
      card: candidateCard,
      needsInput,
      droppedSkills,
      source: 'ai',
    };
  } catch {
    // Gateway failure (AI_UNAVAILABLE, timeout, etc.): fallback to heuristic extractor
    return heuristicExtractor(sanitizedText);
  }
};

export default {
  buildScopeCard,
  heuristicExtractor,
  filterSkills,
  calculateNeedsInput,
  stripHtml,
};
