import { AuditLog } from '../models/AuditLog.js';
import { User } from '../models/User.js';
import { Organisation } from '../models/Organisation.js';
import { Project } from '../models/Project.js';
import { Report } from '../models/Report.js';
import { LlmUsage } from '../models/LlmUsage.js';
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

/**
 * Aggregates LLM usage stats for moderators across a given date range.
 *
 * @param {Object} options
 * @param {string|Date} [options.from]
 * @param {string|Date} [options.to]
 * @returns {Promise<{ calls: number, tokens: Object, estimatedCost: number, failureRate: number, fallbackRate: number, byDay: Array, byTask: Array }>}
 */
export const getLlmUsageStats = async ({ from, to } = {}) => {
  const match = {};
  if (from || to) {
    match.createdAt = {};
    if (from) match.createdAt.$gte = new Date(from);
    if (to) match.createdAt.$lte = new Date(to);
  }

  const overallAgg = await LlmUsage.aggregate([
    { $match: match },
    {
      $group: {
        _id: null,
        calls: { $sum: 1 },
        promptTokens: { $sum: '$promptTokens' },
        completionTokens: { $sum: '$completionTokens' },
        estimatedCost: { $sum: '$estimatedCostINR' },
        failedCalls: {
          $sum: { $cond: [{ $eq: ['$status', 'failure'] }, 1, 0] },
        },
        fallbackCalls: {
          $sum: { $cond: [{ $in: ['$status', ['cached', 'refused']] }, 1, 0] },
        },
      },
    },
  ]);

  const summary = overallAgg[0] || {
    calls: 0,
    promptTokens: 0,
    completionTokens: 0,
    estimatedCost: 0,
    failedCalls: 0,
    fallbackCalls: 0,
  };

  const totalCalls = summary.calls || 0;
  const failureRate = totalCalls > 0 ? Number((summary.failedCalls / totalCalls).toFixed(4)) : 0;
  const fallbackRate = totalCalls > 0 ? Number((summary.fallbackCalls / totalCalls).toFixed(4)) : 0;

  const byDayAgg = await LlmUsage.aggregate([
    { $match: match },
    {
      $group: {
        _id: {
          $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'Asia/Kolkata' },
        },
        calls: { $sum: 1 },
        promptTokens: { $sum: '$promptTokens' },
        completionTokens: { $sum: '$completionTokens' },
        estimatedCost: { $sum: '$estimatedCostINR' },
        failedCalls: {
          $sum: { $cond: [{ $eq: ['$status', 'failure'] }, 1, 0] },
        },
        fallbackCalls: {
          $sum: { $cond: [{ $in: ['$status', ['cached', 'refused']] }, 1, 0] },
        },
      },
    },
    { $sort: { _id: 1 } },
  ]);

  const byDay = byDayAgg.map((item) => ({
    day: item._id,
    calls: item.calls,
    tokens: {
      promptTokens: item.promptTokens,
      completionTokens: item.completionTokens,
      totalTokens: item.promptTokens + item.completionTokens,
    },
    estimatedCost: Number(item.estimatedCost.toFixed(6)),
    failureRate: item.calls > 0 ? Number((item.failedCalls / item.calls).toFixed(4)) : 0,
    fallbackRate: item.calls > 0 ? Number((item.fallbackCalls / item.calls).toFixed(4)) : 0,
  }));

  const byTaskAgg = await LlmUsage.aggregate([
    { $match: match },
    {
      $group: {
        _id: '$task',
        calls: { $sum: 1 },
        promptTokens: { $sum: '$promptTokens' },
        completionTokens: { $sum: '$completionTokens' },
        estimatedCost: { $sum: '$estimatedCostINR' },
        failedCalls: {
          $sum: { $cond: [{ $eq: ['$status', 'failure'] }, 1, 0] },
        },
        fallbackCalls: {
          $sum: { $cond: [{ $in: ['$status', ['cached', 'refused']] }, 1, 0] },
        },
      },
    },
    { $sort: { calls: -1 } },
  ]);

  const byTask = byTaskAgg.map((item) => ({
    task: item._id,
    calls: item.calls,
    tokens: {
      promptTokens: item.promptTokens,
      completionTokens: item.completionTokens,
      totalTokens: item.promptTokens + item.completionTokens,
    },
    estimatedCost: Number(item.estimatedCost.toFixed(6)),
    failureRate: item.calls > 0 ? Number((item.failedCalls / item.calls).toFixed(4)) : 0,
    fallbackRate: item.calls > 0 ? Number((item.fallbackCalls / item.calls).toFixed(4)) : 0,
  }));

  return {
    calls: totalCalls,
    tokens: {
      promptTokens: summary.promptTokens,
      completionTokens: summary.completionTokens,
      totalTokens: summary.promptTokens + summary.completionTokens,
    },
    estimatedCost: Number(summary.estimatedCost.toFixed(6)),
    failureRate,
    fallbackRate,
    byDay,
    byTask,
  };
};

export const adminService = {
  listAuditLogs,
  getStats,
  getLlmUsageStats,
};

export default adminService;
