import { on, EVENTS } from '../../utils/events.js';
import { logger } from '../../utils/logger.js';
import * as ledgerService from '../ledgerService.js';
import { Application } from '../../models/Application.js';
import { Project } from '../../models/Project.js';
import { notify } from '../notificationService.js';
import { messages } from '../../config/messages.js';

let isRegistered = false;

/**
 * Registers domain event listeners for releasing or forfeiting paid task coin stakes.
 */
export const registerStakeListeners = () => {
  if (isRegistered) return;
  isRegistered = true;

  // 1. application.rejected -> release hold
  on(EVENTS.APPLICATION_REJECTED, async (payload) => {
    try {
      const applicationId = payload?.applicationId || payload?.application?._id;
      const studentId = payload?.studentId || payload?.application?.studentId;
      if (!applicationId || !studentId) return;

      const application = await Application.findById(applicationId);
      if (!application || !application.stakeCoins || application.stakeCoins <= 0) {
        return;
      }

      await ledgerService.release(
        studentId,
        String(applicationId),
        'paid_stake_release',
        { projectId: application.projectId }
      );

      const project = await Project.findById(application.projectId).select('scopeCard.title');
      const msg = messages.stakeReleased(project?.scopeCard?.title, application.stakeCoins);
      await notify(studentId, {
        type: 'stake.released',
        title: msg.title,
        message: msg.message,
        link: `/projects/${application.projectId}`,
      });
    } catch (err) {
      if (err.code === 'HOLD_ALREADY_SETTLED' || err.code === 'HOLD_NOT_FOUND') {
        return;
      }
      logger.error({ err: err.message, payload }, 'Failed to release stake on application.rejected');
    }
  });

  // 2. application.withdrawn -> release hold
  on(EVENTS.APPLICATION_WITHDRAWN, async (payload) => {
    try {
      const applicationId = payload?.applicationId || payload?.application?._id;
      const studentId = payload?.studentId || payload?.application?.studentId;
      if (!applicationId || !studentId) return;

      const application = await Application.findById(applicationId);
      if (!application || !application.stakeCoins || application.stakeCoins <= 0) {
        return;
      }

      await ledgerService.release(
        studentId,
        String(applicationId),
        'paid_stake_release',
        { projectId: application.projectId }
      );

      const project = await Project.findById(application.projectId).select('scopeCard.title');
      const msg = messages.stakeReleased(project?.scopeCard?.title, application.stakeCoins);
      await notify(studentId, {
        type: 'stake.released',
        title: msg.title,
        message: msg.message,
        link: `/projects/${application.projectId}`,
      });
    } catch (err) {
      if (err.code === 'HOLD_ALREADY_SETTLED' || err.code === 'HOLD_NOT_FOUND') {
        return;
      }
      logger.error({ err: err.message, payload }, 'Failed to release stake on application.withdrawn');
    }
  });

  // 3. submission.accepted -> release hold
  on(EVENTS.SUBMISSION_ACCEPTED, async (payload) => {
    try {
      const projectId = payload?.projectId;
      const studentId = payload?.studentId;
      if (!projectId || !studentId) return;

      const application = await Application.findOne({
        projectId,
        studentId,
        status: 'selected',
      });

      if (!application || !application.stakeCoins || application.stakeCoins <= 0) {
        return;
      }

      await ledgerService.release(
        studentId,
        String(application._id),
        'paid_stake_release',
        { projectId }
      );

      const project = await Project.findById(projectId).select('scopeCard.title');
      const msg = messages.stakeReleased(project?.scopeCard?.title, application.stakeCoins);
      await notify(studentId, {
        type: 'stake.released',
        title: msg.title,
        message: msg.message,
        link: `/projects/${projectId}`,
      });
    } catch (err) {
      if (err.code === 'HOLD_ALREADY_SETTLED' || err.code === 'HOLD_NOT_FOUND') {
        return;
      }
      logger.error({ err: err.message, payload }, 'Failed to release stake on submission.accepted');
    }
  });

  // 4. assignment.ghosted -> forfeit hold
  on(EVENTS.ASSIGNMENT_GHOSTED, async (payload) => {
    try {
      const projectId = payload?.projectId;
      const studentId = payload?.studentId;
      if (!projectId || !studentId) return;

      const application = await Application.findOne({
        projectId,
        studentId,
        status: 'selected',
      });

      if (!application || !application.stakeCoins || application.stakeCoins <= 0) {
        return;
      }

      await ledgerService.forfeit(
        studentId,
        String(application._id),
        'paid_stake_forfeit',
        { projectId }
      );

      const project = await Project.findById(projectId).select('scopeCard.title');
      const msg = messages.stakeForfeited(project?.scopeCard?.title, application.stakeCoins);
      await notify(studentId, {
        type: 'stake.forfeited',
        title: msg.title,
        message: msg.message,
        link: `/projects/${projectId}`,
      });
    } catch (err) {
      if (err.code === 'HOLD_ALREADY_SETTLED' || err.code === 'HOLD_NOT_FOUND') {
        return;
      }
      logger.error({ err: err.message, payload }, 'Failed to forfeit stake on assignment.ghosted');
    }
  });
};

export default {
  registerStakeListeners,
};
