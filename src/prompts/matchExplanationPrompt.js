import { wrapUserText } from '../utils/promptSafety.js';

export const version = '1.0.0';

/**
 * Builds system and user messages for generating student-project match explanations.
 *
 * @param {Object} args
 * @param {Object} args.breakdown
 * @param {string} args.projectTitle
 * @param {string} args.projectSummary
 * @returns {{ system: string, messages: Array<{ role: string, content: string }>, version: string }}
 */
export const build = ({ breakdown = {}, projectTitle = '', projectSummary = '' } = {}) => {
  const system = `You are the SkillBridge Match Explainer. Rephrase the provided deterministic score breakdown into a encouraging, 2-3 sentence summary explaining why this task suits the student. Never invent or change score numbers.`;

  const userContent = `${wrapUserText(
    JSON.stringify({
      project: { title: projectTitle, summary: projectSummary },
      scoreBreakdown: breakdown,
    })
  )}`;

  return {
    system,
    messages: [{ role: 'user', content: userContent }],
    version,
  };
};

export default {
  version,
  build,
};
