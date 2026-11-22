import { on, EVENTS } from '../../utils/events.js';
import { invalidateAnalyticsCache } from '../analyticsService.js';
import { logger } from '../../utils/logger.js';

/**
 * Registers listeners for invalidating the personal analytics cache:
 * - submission.accepted
 * - feedback.revealed
 */
export const registerAnalyticsListeners = () => {
  on(EVENTS.SUBMISSION_ACCEPTED, (payload) => {
    try {
      const studentId = payload?.studentId;
      if (studentId) {
        invalidateAnalyticsCache(studentId);
      }
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to invalidate analytics cache on submission.accepted');
    }
  });

  on(EVENTS.FEEDBACK_REVEALED, (payload) => {
    try {
      const studentId = payload?.studentId;
      if (studentId) {
        invalidateAnalyticsCache(studentId);
      }
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to invalidate analytics cache on feedback.revealed');
    }
  });
};

export default {
  registerAnalyticsListeners,
};
