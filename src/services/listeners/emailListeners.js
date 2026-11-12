import { on, EVENTS } from '../../utils/events.js';
import { Organisation } from '../../models/Organisation.js';
import { Project } from '../../models/Project.js';
import { User } from '../../models/User.js';
import { emailService } from '../emailService.js';
import { logger } from '../../utils/logger.js';

/**
 * Registers domain event listeners that trigger transactional emails.
 */
export const registerEmailListeners = () => {
  logger.info('Registering email domain event listeners');

  // 1. Organisation verified -> email the requester owner
  on(EVENTS.ORG_VERIFIED, async (payload) => {
    try {
      const orgId = payload?.orgId;
      if (!orgId) return;

      const org = await Organisation.findById(orgId).select('ownerId name');
      if (!org?.ownerId) return;

      const owner = await User.findById(org.ownerId).select('email name emailNotifications');
      if (!owner?.email) return;

      await emailService.send({
        to: owner.email,
        template: 'org_verified',
        data: {
          orgName: org.name,
          link: '/orgs/me',
        },
        user: owner,
        isEssential: false,
      });
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to dispatch email on org.verified');
    }
  });

  // 2. Organisation rejected -> email the requester owner with reason
  on(EVENTS.ORG_REJECTED, async (payload) => {
    try {
      const orgId = payload?.orgId;
      if (!orgId) return;

      const org = await Organisation.findById(orgId).select('ownerId name rejectionReason');
      if (!org?.ownerId) return;

      const owner = await User.findById(org.ownerId).select('email name emailNotifications');
      if (!owner?.email) return;

      await emailService.send({
        to: owner.email,
        template: 'org_rejected',
        data: {
          orgName: org.name,
          reason: payload?.reason || org.rejectionReason || 'Verification requirements not met',
          link: '/orgs/me',
        },
        user: owner,
        isEssential: false,
      });
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to dispatch email on org.rejected');
    }
  });

  // 3. Project assigned -> email the selected student
  on(EVENTS.PROJECT_ASSIGNED, async (payload) => {
    try {
      const studentId = payload?.assignedTo || payload?.studentId;
      const projectId = payload?.projectId;
      if (!studentId || !projectId) return;

      const [student, project] = await Promise.all([
        User.findById(studentId).select('email name emailNotifications'),
        Project.findById(projectId).select('scopeCard.title scopeCard.dueDate'),
      ]);

      if (!student?.email) return;

      await emailService.send({
        to: student.email,
        template: 'task_assigned',
        data: {
          taskTitle: project?.scopeCard?.title || 'Assigned Task',
          dueDate: project?.scopeCard?.dueDate,
          link: `/projects/${projectId}`,
        },
        user: student,
        isEssential: false,
      });
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to dispatch email on project.assigned');
    }
  });
};

export default {
  registerEmailListeners,
};
