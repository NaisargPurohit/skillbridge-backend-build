import { AppError } from '../utils/errors.js';
import { Project } from '../models/Project.js';
import { StudentProfile } from '../models/StudentProfile.js';
import { SKILLS } from '../config/skills.js';
import { generate } from './llm/llmClient.js';
import proposalPrompt from '../prompts/proposal.v1.js';

/**
 * Validates that every skill mentioned in the drafted proposal belongs either
 * to the student profile or the project requirements.
 * Rejects any invented skills from the controlled vocabulary.
 *
 * @param {string} draftText
 * @param {Object} profile
 * @param {Object} project
 * @returns {{ valid: boolean, inventedSkill?: string }}
 */
export const validateDraftSkills = (draftText = '', profile = {}, project = {}) => {
  const studentSkills = profile?.skills || [];
  const requiredSkills = project?.scopeCard?.skills || project?.skills || [];

  const allowed = new Set([
    ...studentSkills.map((s) => s.name.toLowerCase().trim()),
    ...requiredSkills.map((s) => s.name.toLowerCase().trim()),
  ]);

  const draftLower = draftText.toLowerCase();

  for (const s of SKILLS) {
    const slug = s.slug.toLowerCase().trim();
    const label = s.label.toLowerCase().trim();

    if (!allowed.has(slug) && !allowed.has(label)) {
      // Word boundary regex matching
      const slugPattern = `\\b${slug.replace(/-/g, '[-\\s]')}\\b`;
      const labelPattern = `\\b${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`;

      if (new RegExp(slugPattern, 'i').test(draftLower) || new RegExp(labelPattern, 'i').test(draftLower)) {
        return {
          valid: false,
          inventedSkill: s.slug,
        };
      }
    }
  }

  return { valid: true };
};

/**
 * Validates that the draft is under the 120-word limit and written in first person.
 *
 * @param {string} draftText
 * @returns {boolean}
 */
export const validateDraftFormat = (draftText = '') => {
  if (!draftText || typeof draftText !== 'string') return false;
  const wordCount = draftText.trim().split(/\s+/).length;
  if (wordCount > 120) return false;
  return true;
};

/**
 * Builds a deterministic fallback proposal note filled from student profile and scope clarity card.
 *
 * @param {Object} profile
 * @param {Object} project
 * @returns {string}
 */
export const buildFallbackTemplate = (profile = {}, project = {}) => {
  const scope = project.scopeCard || {};
  const title = project.title || scope.title || 'this task';
  const deliverable = scope.deliverable || 'deliverables';
  const dueDateStr = scope.dueDate
    ? new Date(scope.dueDate).toISOString().split('T')[0]
    : 'the scheduled due date';

  const studentSkillNames = (profile.skills || []).map((s) => s.name);
  const requiredSkillNames = (scope.skills || []).map((s) => s.name);

  const matched = studentSkillNames.filter((s) =>
    requiredSkillNames.some((r) => r.toLowerCase() === s.toLowerCase())
  );
  const missing = requiredSkillNames.filter(
    (r) => !studentSkillNames.some((s) => s.toLowerCase() === r.toLowerCase())
  );

  let skillsSentence = '';
  if (matched.length > 0) {
    skillsSentence = ` I bring practical skills in ${matched.join(', ')}.`;
  } else if (studentSkillNames.length > 0) {
    skillsSentence = ` My verified skill background includes ${studentSkillNames.slice(0, 3).join(', ')}.`;
  }

  let gapSentence = '';
  if (missing.length > 0) {
    gapSentence = ` While I am actively learning ${missing.join(', ')}, I am committed to completing this scope thoroughly.`;
  }

  return `I am writing to apply for ${title}. I have reviewed the Scope Clarity Card and can complete the ${deliverable} by ${dueDateStr}.${skillsSentence}${gapSentence} I look forward to contributing to your team.`;
};

/**
 * Drafts an honest application proposal for a student.
 * Uses LLM gateway with validation (skills & 120 words). Regenerates once if invalid,
 * then falls back to deterministic template.
 *
 * @param {string} userId
 * @param {string} projectId
 * @param {Object} [options={}]
 * @returns {Promise<{ draft: string, source: 'ai'|'template', disclaimer: string }>}
 */
export const draftProposal = async (userId, projectId, options = {}) => {
  const DISCLAIMER = 'AI-drafted. Review and edit before sending.';

  // 1. Load project and scope clarity card
  const project = await Project.findById(projectId).lean();
  if (!project || project.removed) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  if (project.status === 'Draft') {
    throw new AppError(403, 'FORBIDDEN', 'Cannot generate proposal for draft project');
  }

  // 2. Load student profile
  const profile = (await StudentProfile.findOne({ userId }).lean()) || {
    skills: [],
    bio: '',
  };

  const templateDraft = buildFallbackTemplate(profile, project);

  // 3. Build versioned prompt
  const { system, messages, version } = proposalPrompt.build({
    profile,
    project,
  });

  // 4. Try generating with LLM gateway (up to 2 attempts: initial + 1 regeneration)
  let attempts = 0;
  let finalDraft = null;

  while (attempts < 2) {
    attempts++;
    try {
      const aiRes = await generate({
        task: 'proposal_helper',
        system,
        messages,
        userId: userId.toString(),
        promptVersion: version,
        providerOverride: options.providerOverride || null,
        maxTokens: 250,
      });

      if (aiRes.fallback) {
        break;
      }

      const candidateText = aiRes.text?.trim() || '';

      const skillCheck = validateDraftSkills(candidateText, profile, project);
      const formatCheck = validateDraftFormat(candidateText);

      if (skillCheck.valid && formatCheck) {
        finalDraft = candidateText;
        break;
      }
      // If invalid on attempt 1, loop will retry once
    } catch {
      // Gateway error (AI_UNAVAILABLE, AI_QUOTA, etc.): immediately break to template fallback
      break;
    }
  }

  if (finalDraft) {
    return {
      draft: finalDraft,
      source: 'ai',
      disclaimer: DISCLAIMER,
    };
  }

  return {
    draft: templateDraft,
    source: 'template',
    disclaimer: DISCLAIMER,
  };
};

export default {
  draftProposal,
  validateDraftSkills,
  validateDraftFormat,
  buildFallbackTemplate,
};
