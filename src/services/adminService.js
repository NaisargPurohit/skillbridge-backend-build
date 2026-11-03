import { AuditLog } from '../models/AuditLog.js';
import { User } from '../models/User.js';
import { Organisation } from '../models/Organisation.js';
import { Project } from '../models/Project.js';
import { Report } from '../models/Report.js';
import { paginate, pageResult } from '../utils/paginate.js';

/**
 * Lists audit log entries sorted newest first with pagination.
 *
 * @param {Object} options
 * @param {number} [options.page=1]
 * @param {number} [options.limit=20]
 * @returns {Promise<{ items: Array, total: number, page: number, limit: number }>}
 */
export const listAuditLogs = async ({ page = 1, limit = 20 } = {}) => {
  const { page: p, limit: l, skip } = paginate({ page, limit });

  const [items, total] = await Promise.all([
    AuditLog.find()
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(l)
      .lean(),
    AuditLog.countDocuments(),
  ]);

  const formattedItems = items.map((doc) => ({
    id: doc._id.toString(),
    actorId: doc.actorId ? doc.actorId.toString() : null,
    action: doc.action,
    targetType: doc.targetType,
    targetId: doc.targetId ? doc.targetId.toString() : null,
    reason: doc.reason || null,
    meta: doc.meta || {},
    createdAt: doc.createdAt,
  }));

  return pageResult(formattedItems, total, p, l);
};

/**
 * Retrieves aggregate platform statistics for moderators:
 * - users by role
 * - organisations by status
 * - projects by status
 * - open reports
 *
 * @returns {Promise<Object>}
 */
export const getStats = async () => {
  const [
    userRoleCounts,
    orgStatusCounts,
    projectStatusCounts,
    openReportsCount,
    reportStatusCounts,
  ] = await Promise.all([
    User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]),
    Organisation.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Project.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Report.countDocuments({ status: 'open' }),
    Report.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);

  const users = {
    student: 0,
    requester: 0,
    moderator: 0,
  };
  for (const item of userRoleCounts) {
    if (item._id && users[item._id] !== undefined) {
      users[item._id] = item.count;
    }
  }

  const organisations = {
    pending: 0,
    verified: 0,
    rejected: 0,
  };
  for (const item of orgStatusCounts) {
    if (item._id && organisations[item._id] !== undefined) {
      organisations[item._id] = item.count;
    }
  }

  const projects = {
    Draft: 0,
    Published: 0,
    Assigned: 0,
    Submitted: 0,
    Revision: 0,
    Accepted: 0,
    Closed: 0,
  };
  for (const item of projectStatusCounts) {
    if (item._id && projects[item._id] !== undefined) {
      projects[item._id] = item.count;
    }
  }

  const reports = {
    open: 0,
    actioned: 0,
    dismissed: 0,
  };
  for (const item of reportStatusCounts) {
    if (item._id && reports[item._id] !== undefined) {
      reports[item._id] = item.count;
    }
  }

  return {
    users,
    organisations,
    projects,
    openReports: openReportsCount,
    reports,
  };
};

export const adminService = {
  listAuditLogs,
  getStats,
};

export default adminService;
