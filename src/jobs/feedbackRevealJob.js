import feedbackService from '../services/feedbackService.js';

/**
 * Hourly job: finds unrevealed reviews whose revealAt has passed,
 * reveals them, moves projects to Closed, and updates ratings aggregates.
 *
 * @param {Date} currentTime
 * @returns {Promise<Object>}
 */
export const runFeedbackReveal = async (currentTime) => {
  return await feedbackService.revealDueFeedback(currentTime);
};

export default runFeedbackReveal;

