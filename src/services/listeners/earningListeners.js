import { on, EVENTS } from '../../utils/events.js';
import { logger } from '../../utils/logger.js';
import { ECONOMY } from '../../config/economy.js';
import * as ledgerService from '../ledgerService.js';
import { Feedback } from '../../models/Feedback.js';

/**
 * Registers domain event listeners for coin earning rules.
 */
export const registerEarningListeners = () => {
  // 1. profile.completed awards +10 (reason: profile_complete, refId: userId, capped: false)
  on(EVENTS.PROFILE_COMPLETED, async (payload) => {
    try {
      const userId = payload?.userId || payload?.studentId;
      if (!userId) return;

      await ledgerService.earn(
        userId,
        ECONOMY.PROFILE_COMPLETE,
        'profile_complete',
        String(userId),
        { source: 'profile.completed' },
        { capped: false }
      );
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to award coins on profile.completed');
    }
  });

  // 2. submission.accepted awards each team member +20 (reason: task_accepted, refId: projectId, capped: true)
  // and +15 once for their first accepted task (reason: first_task, refId: userId, capped: false)
  on(EVENTS.SUBMISSION_ACCEPTED, async (payload) => {
    try {
      const studentId = payload?.studentId || payload?.userId;
      const projectId = payload?.projectId;
      if (!studentId || !projectId) return;

      const recipients = Array.isArray(payload?.teamMembers) && payload.teamMembers.length > 0
        ? payload.teamMembers
        : [studentId];

      for (const recipientId of recipients) {
        // Award task_accepted (+20, capped: true)
        await ledgerService.earn(
          recipientId,
          ECONOMY.ACCEPTED_TASK,
          'task_accepted',
          String(projectId),
          { submissionId: payload?.submissionId },
          { capped: true }
        );

        // Award first_task (+15, capped: false, pays once per user lifetime via refId: studentId)
        await ledgerService.earn(
          recipientId,
          ECONOMY.FIRST_ACCEPTED_TASK,
          'first_task',
          String(recipientId),
          { projectId: String(projectId) },
          { capped: false }
        );
      }
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to award coins on submission.accepted');
    }
  });

  // 3. feedback.revealed awards +5 to a user who received an overall rating of 4 or higher
  // (reason: feedback_good, refId: feedbackId, capped: true)
  on(EVENTS.FEEDBACK_REVEALED, async (payload) => {
    try {
      // Support direct payload with feedback details if provided
      if (payload?.feedbackId && payload?.toUserId && payload?.overall !== undefined) {
        if (payload.overall >= 4) {
          await ledgerService.earn(
            payload.toUserId,
            ECONOMY.FEEDBACK_HIGH_RATING,
            'feedback_good',
            String(payload.feedbackId),
            {
              projectId: payload.projectId ? String(payload.projectId) : undefined,
              overall: payload.overall,
            },
            { capped: true }
          );
        }
        return;
      }

      // Look up revealed reviews for the project
      const projectId = payload?.projectId;
      if (!projectId) return;

      const reviews = await Feedback.find({
        projectId,
      }).lean();

      for (const rev of reviews) {
        if (rev.overall >= 4 && rev.toUserId) {
          await ledgerService.earn(
            rev.toUserId,
            ECONOMY.FEEDBACK_HIGH_RATING,
            'feedback_good',
            rev._id.toString(),
            {
              projectId: String(projectId),
              overall: rev.overall,
              fromUserId: rev.fromUserId?.toString(),
            },
            { capped: true }
          );
        }
      }
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to award coins on feedback.revealed');
    }
  });
};

export default {
  registerEarningListeners,
};
