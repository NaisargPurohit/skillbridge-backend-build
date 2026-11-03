/**
 * Configuration for feedback dimensions, allowed tags, and rating calculations.
 */

export const STUDENT_RATING_DIMENSIONS = Object.freeze([
  'clarity',
  'responsiveness',
  'fairness',
]);

export const REQUESTER_RATING_DIMENSIONS = Object.freeze([
  'quality',
  'communication',
  'timeliness',
]);

export const FEEDBACK_TAGS = Object.freeze([
  'clear_requirements',
  'prompt_feedback',
  'supportive',
  'fair_evaluator',
  'responsive',
  'flexible_deadlines',
  'great_guidance',
  'high_quality_work',
  'quick_delivery',
  'strong_communication',
  'detail_oriented',
  'creative_solutions',
  'reliable',
  'fast_learner',
  'problem_solver',
  'met_all_criteria',
]);

/**
 * Validates whether a tag is in the allowed feedback tags list.
 *
 * @param {string} tag
 * @returns {boolean}
 */
export const isValidFeedbackTag = (tag) => FEEDBACK_TAGS.includes(tag);

/**
 * Computes overall average rating rounded to 1 decimal place.
 *
 * @param {Record<string, number>} ratings
 * @returns {number}
 */
export const computeOverallRating = (ratings = {}) => {
  const values = Object.values(ratings);
  if (values.length === 0) return 0;
  const sum = values.reduce((acc, curr) => acc + curr, 0);
  return Math.round(((sum / values.length) + Number.EPSILON) * 10) / 10;
};

export default {
  STUDENT_RATING_DIMENSIONS,
  REQUESTER_RATING_DIMENSIONS,
  FEEDBACK_TAGS,
  isValidFeedbackTag,
  computeOverallRating,
};
