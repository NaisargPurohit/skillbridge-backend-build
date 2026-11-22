import { on, EVENTS } from '../../utils/events.js';
import { logger } from '../../utils/logger.js';
import { messages } from '../../config/messages.js';
import { notify } from '../notificationService.js';
import { Project } from '../../models/Project.js';
import { Organisation } from '../../models/Organisation.js';

let isRegistered = false;

/**
 * Registers domain event listeners for dispatching in-app notifications.
 */
export const registerNotificationListeners = () => {
  if (isRegistered) {
    return;
  }
  isRegistered = true;

  // 1. Student applies to a project -> notify the requester who owns the task
  on(EVENTS.APPLICATION_CREATED, async (payload) => {
    try {
      const projectId = payload?.projectId || payload?.application?.projectId;
      if (!projectId) return;

      const project = await Project.findById(projectId).select('createdBy scopeCard.title');
      if (project?.createdBy) {
        const msg = messages.applicationCreated(project.scopeCard?.title);
        await notify(project.createdBy, {
          type: 'application.created',
          title: msg.title,
          message: msg.message,
          link: `/projects/${projectId}/applications`,
        });
      }
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to notify on application.created');
    }
  });

  // 2. Project assigned -> notify the selected student(s)
  on(EVENTS.PROJECT_ASSIGNED, async (payload) => {
    try {
      const studentId = payload?.assignedTo || payload?.studentId;
      const projectId = payload?.projectId;
      if (!studentId || !projectId) return;

      const project = await Project.findById(projectId).select('scopeCard.title team');
      const msg = messages.projectAssigned(project?.scopeCard?.title);
      const recipients = (Array.isArray(project?.team) && project.team.length > 0)
        ? project.team
        : [studentId];

      for (const recId of recipients) {
        await notify(recId, {
          type: 'project.assigned',
          title: msg.title,
          message: msg.message,
          link: `/projects/${projectId}`,
        });
      }
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to notify on project.assigned');
    }
  });

  // 3. Application rejected -> notify the rejected student
  on(EVENTS.APPLICATION_REJECTED, async (payload) => {
    try {
      const studentId = payload?.studentId;
      const projectId = payload?.projectId;
      if (!studentId) return;

      let projectTitle = '';
      if (projectId) {
        const project = await Project.findById(projectId).select('scopeCard.title');
        projectTitle = project?.scopeCard?.title || '';
      }

      const msg = messages.applicationRejected(projectTitle);
      await notify(studentId, {
        type: 'application.rejected',
        title: msg.title,
        message: msg.message,
        link: projectId ? `/projects/${projectId}` : '',
      });
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to notify on application.rejected');
    }
  });

  // 4. Organisation verified -> notify the requester owner
  on(EVENTS.ORG_VERIFIED, async (payload) => {
    try {
      const orgId = payload?.orgId;
      if (!orgId) return;

      const org = await Organisation.findById(orgId).select('ownerId name');
      if (org?.ownerId) {
        const msg = messages.orgVerified(org.name);
        await notify(org.ownerId, {
          type: 'org.verified',
          title: msg.title,
          message: msg.message,
          link: '/orgs/me',
        });
      }
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to notify on org.verified');
    }
  });

  // 5. Organisation rejected -> notify the requester owner
  on(EVENTS.ORG_REJECTED, async (payload) => {
    try {
      const orgId = payload?.orgId;
      if (!orgId) return;

      const org = await Organisation.findById(orgId).select('ownerId name');
      if (org?.ownerId) {
        const msg = messages.orgRejected(org.name, payload?.reason);
        await notify(org.ownerId, {
          type: 'org.rejected',
          title: msg.title,
          message: msg.message,
          link: '/orgs/me',
        });
      }
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to notify on org.rejected');
    }
  });

  // 6. Work submitted -> notify the requester who owns the task
  on(EVENTS.SUBMISSION_CREATED, async (payload) => {
    try {
      const projectId = payload?.projectId;
      let requesterId = payload?.requesterId;
      let projectTitle = payload?.projectTitle;

      if ((!requesterId || !projectTitle) && projectId) {
        const project = await Project.findById(projectId).select('createdBy scopeCard.title');
        if (project) {
          requesterId = requesterId || project.createdBy;
          projectTitle = projectTitle || project.scopeCard?.title;
        }
      }

      if (requesterId) {
        const msg = messages.submissionCreated(projectTitle);
        await notify(requesterId, {
          type: 'submission.created',
          title: msg.title,
          message: msg.message,
          link: projectId ? `/projects/${projectId}/submissions` : '',
        });
      }
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to notify on submission.created');
    }
  });

  // 7. Revision requested -> notify the assigned student
  on(EVENTS.REVISION_REQUESTED, async (payload) => {
    try {
      const projectId = payload?.projectId;
      let studentId = payload?.studentId;
      let projectTitle = payload?.projectTitle;

      if ((!studentId || !projectTitle) && projectId) {
        const project = await Project.findById(projectId).select('assignedTo scopeCard.title');
        if (project) {
          studentId = studentId || project.assignedTo;
          projectTitle = projectTitle || project.scopeCard?.title;
        }
      }

      if (studentId) {
        const msg = messages.revisionRequested(projectTitle);
        await notify(studentId, {
          type: 'revision.requested',
          title: msg.title,
          message: msg.message,
          link: projectId ? `/projects/${projectId}` : '',
        });
      }
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to notify on revision.requested');
    }
  });

  // 8. Submission accepted -> notify the student
  on(EVENTS.SUBMISSION_ACCEPTED, async (payload) => {
    try {
      const projectId = payload?.projectId;
      let studentId = payload?.studentId;
      let projectTitle = payload?.projectTitle;

      if ((!studentId || !projectTitle) && projectId) {
        const project = await Project.findById(projectId).select('assignedTo scopeCard.title');
        if (project) {
          studentId = studentId || project.assignedTo;
          projectTitle = projectTitle || project.scopeCard?.title;
        }
      }

      if (studentId) {
        const msg = messages.submissionAccepted(projectTitle);
        const recipients = (Array.isArray(payload?.teamMembers) && payload.teamMembers.length > 0)
          ? payload.teamMembers
          : [studentId];

        for (const recId of recipients) {
          await notify(recId, {
            type: 'submission.accepted',
            title: msg.title,
            message: msg.message,
            link: projectId ? `/projects/${projectId}` : '',
          });
        }
      }
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to notify on submission.accepted');
    }
  });

  // Feedback revealed -> notify both student and requester
  on(EVENTS.FEEDBACK_REVEALED, async (payload) => {
    try {
      const recipientIds = payload?.recipientIds || [payload?.studentId, payload?.requesterId, payload?.userId].filter(Boolean);
      const uniqueRecipients = [...new Set(recipientIds.map((id) => id.toString()))];
      for (const recipientId of uniqueRecipients) {
        const msg = messages.feedbackRevealed(payload?.projectTitle);
        await notify(recipientId, {
          type: 'feedback.revealed',
          title: msg.title,
          message: msg.message,
          link: payload?.projectId ? `/projects/${payload.projectId}` : '',
        });
      }
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to notify on feedback.revealed');
    }
  });

  on(EVENTS.ASSIGNMENT_GHOSTED, async (payload) => {
    try {
      const projectId = payload?.projectId;
      let studentId = payload?.studentId;
      let requesterId = payload?.requesterId;
      let projectTitle = payload?.projectTitle;

      if (projectId && (!studentId || !requesterId || !projectTitle)) {
        const project = await Project.findById(projectId).select('assignedTo createdBy scopeCard.title');
        if (project) {
          studentId = studentId || project.assignedTo;
          requesterId = requesterId || project.createdBy;
          projectTitle = projectTitle || project.scopeCard?.title;
        }
      }

      const msg = messages.assignmentGhosted(projectTitle);
      const recipients = [studentId, requesterId].filter(Boolean);
      const uniqueRecipients = [...new Set(recipients.map((id) => id.toString()))];

      for (const recipientId of uniqueRecipients) {
        await notify(recipientId, {
          type: 'assignment.ghosted',
          title: msg.title,
          message: msg.message,
          link: projectId ? `/projects/${projectId}` : '',
        });
      }
    } catch (err) {
      logger.error({ err: err.message, payload }, 'Failed to notify on assignment.ghosted');
    }
  });
};

/**
 * Resets listener registration flag (useful for test isolation).
 */
export const resetNotificationListeners = () => {
  isRegistered = false;
};

export default {
  registerNotificationListeners,
  resetNotificationListeners,
};
