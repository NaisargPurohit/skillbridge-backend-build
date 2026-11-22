import { wrapUserText } from '../utils/promptSafety.js';

export const version = '1.0.0';

/**
 * Builds system and user messages for FAQ inquiries.
 *
 * @param {Object} args
 * @param {string} args.question
 * @param {Array<{ q: string, a: string }>} [args.kb]
 * @returns {{ system: string, messages: Array<{ role: string, content: string }>, version: string }}
 */
export const build = ({ question, kb = [] } = {}) => {
  const system = `You are the SkillBridge FAQ assistant. Answer the user question based strictly on campus micro-work knowledge. Keep answers concise, factual, and helpful.`;

  const kbContext = kb.length
    ? `\nReference knowledge:\n${kb.map((item) => `Q: ${item.q}\nA: ${item.a}`).join('\n\n')}`
    : '';

  const userContent = `${wrapUserText(question || '')}${kbContext}`;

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
