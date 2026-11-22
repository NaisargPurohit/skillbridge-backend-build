import { on, EVENTS } from '../../utils/events.js';
import { logger } from '../../utils/logger.js';
import * as activityService from '../activityService.js';

/**
 * Registers domain event listeners to record active days for users.
 */
export const registerActivityListeners = () => {
  // 1. Application created -> student active
  on(EVENTS.APPLICATION_CREATED, async (payload) => {
    try {
      const studentId = payload?.studentId || payload?.userId;
      if (studentId) {
        await activityService.log(studentId, 'application.created');
      }
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to log activity on application.created');
    }
  });

  // 2. Submission created -> student active
  on(EVENTS.SUBMISSION_CREATED, async (payload) => {
    try {
      const studentId = payload?.studentId || payload?.userId;
      if (studentId) {
        await activityService.log(studentId, 'submission.created');
      }
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to log activity on submission.created');
    }
  });

  // 3. Feedback submitted -> reviewer active
  on(EVENTS.FEEDBACK_SUBMITTED, async (payload) => {
    try {
      const reviewerId = payload?.fromUserId || payload?.userId;
      if (reviewerId) {
        await activityService.log(reviewerId, 'feedback.submitted');
      }
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to log activity on feedback.submitted');
    }
  });

  // 4. Submission accepted -> student(s) active
  on(EVENTS.SUBMISSION_ACCEPTED, async (payload) => {
    try {
      const studentId = payload?.studentId || payload?.userId;
      if (!studentId) return;

      const recipients = (Array.isArray(payload?.teamMembers) && payload.teamMembers.length > 0)
        ? payload.teamMembers
        : [studentId];

      for (const recId of recipients) {
        await activityService.log(recId, 'submission.accepted');
      }
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to log activity on submission.accepted');
    }
  });

  // 5. Profile completed -> user active
  on(EVENTS.PROFILE_COMPLETED, async (payload) => {
    try {
      const userId = payload?.userId || payload?.studentId;
      if (userId) {
        await activityService.log(userId, 'profile.completed');
      }
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to log activity on profile.completed');
    }
  });
};

export default {
  registerActivityListeners,
};
