import { Project } from '../models/Project.js';
import { StudentProfile } from '../models/StudentProfile.js';
import { SKILLS } from '../config/skills.js';
import { generate } from './llm/llmClient.js';
import { buildVisibilityFilter } from './visibility.js';
import roadmapPrompt from '../prompts/roadmap.v1.js';

/**
 * Deterministically finds skills required by visible Published tasks where the
 * student's level is lower, ranks them by how many tasks need them, and for
 * each gap lists up to 3 'stepping stone' tasks that need that skill at no more
 * than one level above the student's current level. No AI in this step.
 *
 * @param {Object} profile - Student profile with skills [{ name, level }]
 * @param {Array<Object>} openTasks - Array of visible Published projects
 * @returns {Array<Object>} Top 5 skill gaps with stepping stone tasks
 */
export const gapAnalysis = (profile = {}, openTasks = []) => {
  const studentSkills = profile?.skills || [];
  const studentSkillsMap = new Map();

  for (const s of studentSkills) {
    if (s && s.name) {
      studentSkillsMap.set(String(s.name).trim().toLowerCase(), Number(s.level) || 0);
    }
  }

  // Map to track gaps: normalizedSkill -> gap record
  const gapsMap = new Map();

  for (const task of openTasks) {
    if (!task) continue;
    const reqSkills = task.scopeCard?.skills || task.skills || [];
    const taskId = (task._id || task.id)?.toString();
    const taskTitle = task.title || task.scopeCard?.title || 'Campus Task';

    for (const req of reqSkills) {
      if (!req || !req.name) continue;
      const rawName = String(req.name).trim();
      const normName = rawName.toLowerCase();
      const reqLevel = Math.max(1, Number(req.level) || 1);
      const studentLevel = studentSkillsMap.get(normName) || 0;

      if (reqLevel > studentLevel) {
        if (!gapsMap.has(normName)) {
          gapsMap.set(normName, {
            skill: rawName,
            currentLevel: studentLevel,
            targetLevel: reqLevel,
            taskIds: new Set(),
            stepTasksMap: new Map(),
          });
        }

        const gapEntry = gapsMap.get(normName);
        gapEntry.targetLevel = Math.max(gapEntry.targetLevel, reqLevel);
        gapEntry.taskIds.add(taskId);

        // Stepping stone task: requires skill at no more than 1 level above student's current level
        if (reqLevel <= studentLevel + 1) {
          if (!gapEntry.stepTasksMap.has(taskId)) {
            gapEntry.stepTasksMap.set(taskId, {
              projectId: taskId,
              title: taskTitle,
            });
          }
        }
      }
    }
  }

  // Format gaps
  const gaps = Array.from(gapsMap.values()).map((entry) => {
    // Sort stepTasks deterministically by title, then projectId
    const stepTasks = Array.from(entry.stepTasksMap.values())
      .sort((a, b) => a.title.localeCompare(b.title) || a.projectId.localeCompare(b.projectId))
      .slice(0, 3);

    return {
      skill: entry.skill,
      currentLevel: entry.currentLevel,
      targetLevel: entry.targetLevel,
      demandCount: entry.taskIds.size,
      stepTasks,
    };
  });

  // Rank by demandCount descending, then skill name ascending for deterministic ties
  gaps.sort((a, b) => {
    if (b.demandCount !== a.demandCount) {
      return b.demandCount - a.demandCount;
    }
    return a.skill.localeCompare(b.skill);
  });

  // Limit to top 5 gaps
  return gaps.slice(0, 5);
};

/**
 * Builds a deterministic 3-sentence template summary using only the computed gaps.
 *
 * @param {Array<Object>} gaps
 * @returns {string}
 */
export const buildTemplateSummary = (gaps = []) => {
  if (!gaps || gaps.length === 0) {
    return 'You currently match all required skill levels for open tasks on SkillBridge! Keep up the great work and check back regularly as new tasks are published. Continuing to practice your existing skills will keep your profile competitive.';
  }

  const skillNames = gaps.map((g) => g.skill).join(', ');
  return `Building skills in ${skillNames} will unlock the greatest number of active tasks on SkillBridge. Consider starting with the recommended stepping stone tasks to advance your proficiency step-by-step. Focused practice on these high-demand skills will steadily expand your campus micro-work opportunities.`;
};

/**
 * Validates that every skill mentioned in the summary text belongs to the gaps list.
 * Any other skill from the controlled vocabulary SKILLS triggers a violation.
 *
 * @param {string} summaryText
 * @param {Array<Object>} gaps
 * @returns {boolean}
 */
export const validateSummarySkills = (summaryText = '', gaps = []) => {
  if (!summaryText || typeof summaryText !== 'string') return false;

  const allowed = new Set(gaps.map((g) => g.skill.toLowerCase().trim()));
  const textLower = summaryText.toLowerCase();

  for (const s of SKILLS) {
    const slug = s.slug.toLowerCase().trim();
    const label = s.label.toLowerCase().trim();

    if (!allowed.has(slug) && !allowed.has(label)) {
      const slugPattern = `\\b${slug.replace(/-/g, '[-\\s]')}\\b`;
      const labelPattern = `\\b${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`;

      if (new RegExp(slugPattern, 'i').test(textLower) || new RegExp(labelPattern, 'i').test(textLower)) {
        return false;
      }
    }
  }

  return true;
};

/**
 * Generates an encouraging 3-sentence summary for the roadmap via LLM gateway,
 * falling back to the template summary on failure or guard violation.
 *
 * @param {Array<Object>} gaps
 * @param {Object} [options={}]
 * @returns {Promise<{ summary: string, source: 'ai'|'template' }>}
 */
export const generateRoadmapSummary = async (gaps = [], options = {}) => {
  const fallbackSummary = buildTemplateSummary(gaps);

  if (!gaps || gaps.length === 0) {
    return {
      summary: fallbackSummary,
      source: 'template',
    };
  }

  try {
    const prompt = roadmapPrompt.build({ gaps });
    const aiRes = await generate({
      task: 'roadmap',
      system: prompt.system,
      messages: prompt.messages,
      userId: options.userId ? options.userId.toString() : null,
      providerOverride: options.providerOverride || null,
      promptVersion: roadmapPrompt.version,
    });

    if (aiRes.fallback) {
      return {
        summary: fallbackSummary,
        source: 'template',
      };
    }

    const aiText = aiRes.text?.trim() || '';

    if (!validateSummarySkills(aiText, gaps)) {
      return {
        summary: fallbackSummary,
        source: 'template',
      };
    }

    return {
      summary: aiText,
      source: 'ai',
    };
  } catch {
    return {
      summary: fallbackSummary,
      source: 'template',
    };
  }
};

/**
 * Orchestrates full roadmap calculation for a student.
 *
 * @param {string} userId
 * @param {Object} [options={}]
 * @returns {Promise<{ gaps: Array<Object>, summary: string, source: string }>}
 */
export const getRoadmap = async (userId, options = {}) => {
  const profile = await StudentProfile.findOne({ userId }).lean();
  const visibilityFilter = buildVisibilityFilter({ _id: userId, role: 'student' });
  const openTasks = await Project.find({ ...visibilityFilter, status: 'Published' }).lean();

  const gaps = gapAnalysis(profile || { skills: [] }, openTasks);
  const { summary, source } = await generateRoadmapSummary(gaps, {
    userId,
    providerOverride: options.providerOverride || null,
  });

  return {
    gaps,
    summary,
    source,
  };
};

export default {
  gapAnalysis,
  buildTemplateSummary,
  validateSummarySkills,
  generateRoadmapSummary,
  getRoadmap,
};

