import { ProfileView } from '../models/ProfileView.js';
import { isPremium } from './premiumService.js';
import { paginate, pageResult } from '../utils/paginate.js';
import { now as getNow } from '../utils/time.js';

/**
 * Returns summary counts of profile views (last 7 days and last 30 days)
 * and whether detailed list is locked.
 *
 * @param {string|import('mongoose').Types.ObjectId} studentId
 * @param {Object} user - Authenticated student user
 * @param {Date} [clock=null] - Injectable clock reference
 * @returns {Promise<{ count7d: number, count30d: number, isLocked: boolean, locked: boolean }>}
 */
export const getProfileViewsSummary = async (studentId, user, clock = null) => {
  const currentTime = clock instanceof Date ? clock : (clock ? new Date(clock) : getNow());
  const sevenDaysAgo = new Date(currentTime.getTime() - 7 * 24 * 60 * 60 * 1000);
  const thirtyDaysAgo = new Date(currentTime.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [count7d, count30d] = await Promise.all([
    ProfileView.countDocuments({
      studentId,
      viewedAt: { $gte: sevenDaysAgo },
    }),
    ProfileView.countDocuments({
      studentId,
      viewedAt: { $gte: thirtyDaysAgo },
    }),
  ]);

  const locked = !isPremium(user, currentTime);

  return {
    count7d,
    count30d,
    isLocked: locked,
    locked,
  };
};

/**
 * Returns paginated list of profile views for premium students.
 * Never exposes viewer personal name or account, only organisation name.
 *
 * @param {string|import('mongoose').Types.ObjectId} studentId
 * @param {Object} [paginationQuery={}]
 * @returns {Promise<Object>} Paginated envelope
 */
export const getProfileViewsList = async (studentId, paginationQuery = {}) => {
  const { page, limit, skip } = paginate(paginationQuery);

  const [views, total] = await Promise.all([
    ProfileView.find({ studentId })
      .sort({ viewedAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    ProfileView.countDocuments({ studentId }),
  ]);

  const items = views.map((v) => ({
    organisationName: v.viewerOrgName,
    viewedAt: v.viewedAt,
    source: v.source,
  }));

  return pageResult(items, total, page, limit);
};

/**
 * Deletes all profile view records for a student (for account deletion).
 *
 * @param {string|import('mongoose').Types.ObjectId} studentId
 * @returns {Promise<number>} Number of deleted views
 */
export const deleteProfileViewsForStudent = async (studentId) => {
  const result = await ProfileView.deleteMany({ studentId });
  return result.deletedCount || 0;
};

export default {
  getProfileViewsSummary,
  getProfileViewsList,
  deleteProfileViewsForStudent,
};
