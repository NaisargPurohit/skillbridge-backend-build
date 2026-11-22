/**
 * LLM Token Pricing in INR
 * Used for estimating cost and tracking monthly budget thresholds.
 */
export const LLM_PRICING = Object.freeze({
  'gemini-1.5-flash': {
    promptPerTokenINR: 0.00000625,
    completionPerTokenINR: 0.000025,
  },
  'gemini-1.5-pro': {
    promptPerTokenINR: 0.00029,
    completionPerTokenINR: 0.00116,
  },
  'gpt-4o-mini': {
    promptPerTokenINR: 0.0000125,
    completionPerTokenINR: 0.00005,
  },
  'claude-3-5-haiku-20241022': {
    promptPerTokenINR: 0.00008,
    completionPerTokenINR: 0.0004,
  },
  mock: {
    promptPerTokenINR: 0.000001,
    completionPerTokenINR: 0.000001,
  },
  default: {
    promptPerTokenINR: 0.00001,
    completionPerTokenINR: 0.00003,
  },
});

/**
 * Estimates cost in INR for a given model and token counts.
 *
 * @param {Object} params
 * @param {string} [params.model]
 * @param {number} [params.promptTokens=0]
 * @param {number} [params.completionTokens=0]
 * @returns {number} Cost in INR rounded to 6 decimal places
 */
export const estimateCostINR = ({ model, promptTokens = 0, completionTokens = 0 } = {}) => {
  const pricing = LLM_PRICING[model] || LLM_PRICING.default;
  const promptCost = (promptTokens || 0) * pricing.promptPerTokenINR;
  const completionCost = (completionTokens || 0) * pricing.completionPerTokenINR;
  return Number((promptCost + completionCost).toFixed(6));
};

export default {
  LLM_PRICING,
  estimateCostINR,
};
