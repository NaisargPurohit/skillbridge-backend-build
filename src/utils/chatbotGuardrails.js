/**
 * Shared guardrails for the SkillBridge FAQ chatbot.
 * Sensitive topics (medical, legal, financial, tax) are refused deterministically
 * on the user's last message before any external LLM call is made.
 */

export const SENSITIVE_TOPIC_REGEX =
  /\b(medical|medicine|pain|paracetamol|prescription|doctor|legal|lawyer|lawsuit|sue|defamation|financial|tax|taxes|cryptocurrency|crypto|loan|futures|savings|black\s+money|settle|invest|investing|investment|stocks|stock\s+market)\b/i;

export const SENSITIVE_TOPIC_REFUSAL =
  'I cannot provide medical, legal, financial, or tax advice. Please consult a qualified professional or contact campus administration.';

/**
 * Checks whether the user's message touches a restricted advice topic.
 *
 * @param {string} [message='']
 * @returns {boolean}
 */
export const isSensitiveTopic = (message = '') => {
  const cleaned = String(message || '').replace(/<\/?user_data>/gi, '').trim();
  return SENSITIVE_TOPIC_REGEX.test(cleaned);
};

export default {
  SENSITIVE_TOPIC_REGEX,
  SENSITIVE_TOPIC_REFUSAL,
  isSensitiveTopic,
};
