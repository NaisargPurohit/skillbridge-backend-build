import mongoose from 'mongoose';
import { Report } from '../models/Report.js';
import { User } from '../models/User.js';
import { Project } from '../models/Project.js';
import { Organisation } from '../models/Organisation.js';
import { Feedback } from '../models/Feedback.js';
import { auditService } from './auditService.js';
import { notificationService } from './notificationService.js';
import { messages } from '../config/messages.js';
import { transition, PROJECT_TRANSITIONS } from './projectStateMachine.js';
import { AppError } from '../utils/errors.js';
import { paginate, pageResult } from '../utils/paginate.js';
import { now } from '../utils/time.js';

/**
 * Creates a report on a user, project, organisation, or feedback.
 *
 * @param {string|mongoose.Types.ObjectId} reporterId
 * @param {Object} data
 * @param {'project'|'user'|'feedback'|'organisation'} data.targetType
 * @param {string|mongoose.Types.ObjectId} data.targetId
 * @param {'spam'|'unsafe'|'misleading'|'harassment'|'other'} data.reason
 * @param {string} [data.details='']
 * @returns {Promise<import('../models/Report.js').Report>}
 */
export const createReport = async (reporterId, { targetType, targetId, reason, details = '' }) => {
  const reporterIdStr = reporterId.toString();
  const targetIdStr = targetId.toString();

  // Validate target existence and self-reporting
  if (targetType === 'user') {
    if (targetIdStr === reporterIdStr) {
      throw new AppError(400, 'CANNOT_REPORT_SELF', 'You cannot report yourself');
    }
    const targetUser = await User.findById(targetId);
    if (!targetUser) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Target user not found');
    }
  } else if (targetType === 'project') {
    const targetProject = await Project.findById(targetId);
    if (!targetProject) {
      throw new AppError(404, 'PROJECT_NOT_FOUND', 'Target project not found');
    }
    if (targetProject.createdBy && targetProject.createdBy.toString() === reporterIdStr) {
      throw new AppError(400, 'CANNOT_REPORT_SELF', 'You cannot report your own project');
    }
  } else if (targetType === 'organisation') {
    const targetOrg = await Organisation.findById(targetId);
    if (!targetOrg) {
      throw new AppError(404, 'ORG_NOT_FOUND', 'Target organisation not found');
    }
    if (targetOrg.ownerId && targetOrg.ownerId.toString() === reporterIdStr) {
      throw new AppError(400, 'CANNOT_REPORT_SELF', 'You cannot report your own organisation');
    }
  } else if (targetType === 'feedback') {
    const targetFeedback = await Feedback.findById(targetId);
    if (!targetFeedback) {
      throw new AppError(404, 'FEEDBACK_NOT_FOUND', 'Target feedback not found');
    }
    if (targetFeedback.fromUserId && targetFeedback.fromUserId.toString() === reporterIdStr) {
      throw new AppError(400, 'CANNOT_REPORT_SELF', 'You cannot report your own feedback');
    }
  }

  // Check for existing open report by this user on this target
  const existingReport = await Report.findOne({
    reporterId,
    targetType,
    targetId,
    status: 'open',
  });

  if (existingReport) {
    throw new AppError(409, 'DUPLICATE_REPORT', 'You already have an open report for this target');
  }

  const report = await Report.create({
    reporterId,
    targetType,
    targetId,
    reason,
    details: details ? details.trim() : '',
    status: 'open',
    createdAt: now(),
  });

  return report;
};

/**
 * Lists reports with optional status filtering and pagination (moderator only).
 *
 * @param {Object} options
 * @param {'open'|'actioned'|'dismissed'} [options.status]
 * @param {number} [options.page=1]
 * @param {number} [options.limit=20]
 * @returns {Promise<{ items: Array, total: number, page: number, limit: number }>}
 */
export const listReports = async ({ status, page = 1, limit = 20 } = {}) => {
  const filter = {};
  if (status) {
    filter.status = status;
  }

  const { page: p, limit: l, skip } = paginate({ page, limit });

  const [items, total] = await Promise.all([
    Report.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(l)
      .lean(),
    Report.countDocuments(filter),
  ]);

  const formattedItems = items.map((doc) => ({
    id: doc._id.toString(),
    reporterId: doc.reporterId ? doc.reporterId.toString() : null,
    targetType: doc.targetType,
    targetId: doc.targetId ? doc.targetId.toString() : null,
    reason: doc.reason,
    details: doc.details,
    status: doc.status,
    actionBy: doc.actionBy ? doc.actionBy.toString() : null,
    actionNote: doc.actionNote || null,
    actionAt: doc.actionAt || null,
    createdAt: doc.createdAt,
  }));

  return pageResult(formattedItems, total, p, l);
};

/**
 * Resolves target user associated with a report.
 *
 * @param {import('../models/Report.js').Report} report
 * @returns {Promise<import('../models/User.js').User|null>}
 */
const resolveTargetUser = async (report) => {
  if (report.targetType === 'user') {
    return User.findById(report.targetId);
  }
  if (report.targetType === 'project') {
    const project = await Project.findById(report.targetId);
    return project && project.createdBy ? User.findById(project.createdBy) : null;
  }
  if (report.targetType === 'organisation') {
    const org = await Organisation.findById(report.targetId);
    return org && org.ownerId ? User.findById(org.ownerId) : null;
  }
  if (report.targetType === 'feedback') {
    const fb = await Feedback.findById(report.targetId);
    return fb && fb.fromUserId ? User.findById(fb.fromUserId) : null;
  }
  return null;
};

/**
 * Takes action on an open report (moderators only).
 * Actions: 'dismiss' | 'remove_content' | 'suspend_user' | 'warn'.
 * Note is required.
 *
 * @param {string|mongoose.Types.ObjectId} reportId
 * @param {string|mongoose.Types.ObjectId} moderatorId
 * @param {Object} payload
 * @param {'dismiss'|'remove_content'|'suspend_user'|'warn'} payload.action
 * @param {string} payload.note
 * @returns {Promise<import('../models/Report.js').Report>}
 */
export const actionReport = async (reportId, moderatorId, { action, note }) => {
  if (!mongoose.Types.ObjectId.isValid(reportId)) {
    throw new AppError(404, 'REPORT_NOT_FOUND', 'Report not found');
  }

  const report = await Report.findById(reportId);
  if (!report) {
    throw new AppError(404, 'REPORT_NOT_FOUND', 'Report not found');
  }

  if (report.status !== 'open') {
    throw new AppError(409, 'REPORT_ALREADY_RESOLVED', 'Report has already been resolved');
  }

  const trimmedNote = note.trim();
  const actionTime = now();

  if (action === 'dismiss') {
    report.status = 'dismissed';
    report.actionBy = moderatorId;
    report.actionNote = trimmedNote;
    report.actionAt = actionTime;
    await report.save();

    await auditService.record(
      moderatorId,
      'report.dismiss',
      'Report',
      report._id,
      trimmedNote,
      {
        action: 'dismiss',
        targetType: report.targetType,
        targetId: report.targetId,
      }
    );

    const outcomeMsg = messages.reportOutcome('dismiss', trimmedNote);
    await notificationService.notify(report.reporterId, {
      type: 'report.outcome',
      title: outcomeMsg.title,
      message: outcomeMsg.message,
    });

    return report;
  }

  if (action === 'remove_content') {
    if (report.targetType === 'project') {
      const project = await Project.findById(report.targetId);
      if (!project) {
        throw new AppError(404, 'PROJECT_NOT_FOUND', 'Target project not found');
      }
      project.removed = true;
      if (PROJECT_TRANSITIONS[project.status]?.includes('Closed')) {
        transition(project, 'Closed');
        project.closedAt = actionTime;
      }
      await project.save();
    } else if (report.targetType === 'user') {
      throw new AppError(400, 'INVALID_ACTION', 'Cannot remove_content for a user target');
    }

    report.status = 'actioned';
    report.actionBy = moderatorId;
    report.actionNote = trimmedNote;
    report.actionAt = actionTime;
    await report.save();

    await auditService.record(
      moderatorId,
      'report.remove_content',
      'Report',
      report._id,
      trimmedNote,
      {
        action: 'remove_content',
        targetType: report.targetType,
        targetId: report.targetId,
      }
    );

    const outcomeMsg = messages.reportOutcome('remove_content', trimmedNote);
    await notificationService.notify(report.reporterId, {
      type: 'report.outcome',
      title: outcomeMsg.title,
      message: outcomeMsg.message,
    });

    return report;
  }

  if (action === 'suspend_user') {
    const userToSuspend = await resolveTargetUser(report);

    if (!userToSuspend) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Target user to suspend not found');
    }

    if (userToSuspend.role === 'moderator') {
      throw new AppError(403, 'CANNOT_SUSPEND_MODERATOR', 'A moderator cannot suspend another moderator');
    }

    userToSuspend.suspended = true;
    userToSuspend.tokenVersion = (userToSuspend.tokenVersion || 0) + 1;
    await userToSuspend.save();

    report.status = 'actioned';
    report.actionBy = moderatorId;
    report.actionNote = trimmedNote;
    report.actionAt = actionTime;
    await report.save();

    await auditService.record(
      moderatorId,
      'report.suspend_user',
      'Report',
      report._id,
      trimmedNote,
      {
        action: 'suspend_user',
        targetType: report.targetType,
        targetId: report.targetId,
        suspendedUserId: userToSuspend._id,
      }
    );

    const outcomeMsg = messages.reportOutcome('suspend_user', trimmedNote);
    await notificationService.notify(report.reporterId, {
      type: 'report.outcome',
      title: outcomeMsg.title,
      message: outcomeMsg.message,
    });

    return report;
  }

  if (action === 'warn') {
    const userToWarn = await resolveTargetUser(report);

    if (!userToWarn) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Target user to warn not found');
    }

    // Warn sends the target user a notification
    const warnMsg = messages.moderatorWarning(trimmedNote);
    await notificationService.notify(userToWarn._id, {
      type: 'moderator.warning',
      title: warnMsg.title,
      message: warnMsg.message,
    });

    report.status = 'actioned';
    report.actionBy = moderatorId;
    report.actionNote = trimmedNote;
    report.actionAt = actionTime;
    await report.save();

    await auditService.record(
      moderatorId,
      'report.warn',
      'Report',
      report._id,
      trimmedNote,
      {
        action: 'warn',
        targetType: report.targetType,
        targetId: report.targetId,
        warnedUserId: userToWarn._id,
      }
    );

    const outcomeMsg = messages.reportOutcome('warn', trimmedNote);
    await notificationService.notify(report.reporterId, {
      type: 'report.outcome',
      title: outcomeMsg.title,
      message: outcomeMsg.message,
    });

    return report;
  }

  throw new AppError(400, 'INVALID_ACTION', `Unsupported action: ${action}`);
};

export const reportService = {
  createReport,
  listReports,
  actionReport,
};

export default reportService;
