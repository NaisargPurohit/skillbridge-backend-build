import mongoose from 'mongoose';
import { Project } from '../models/Project.js';
import { Feedback } from '../models/Feedback.js';
import { CoinLedger } from '../models/CoinLedger.js';
import { ActivityDay } from '../models/ActivityDay.js';
import { getStreak } from './activityService.js';
import { now as getNow, istDateString } from '../utils/time.js';

// In-memory analytics cache (TTL: 5 minutes)
const analyticsCache = new Map();
const CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Clears the cache for a specific user, or all users if no userId is provided.
 *
 * @param {string|import('mongoose').Types.ObjectId} [userId]
 */
export const invalidateAnalyticsCache = (userId) => {
  if (!userId) {
    analyticsCache.clear();
    return;
  }
  const prefix = String(userId);
  for (const key of analyticsCache.keys()) {
    if (key.startsWith(prefix)) {
      analyticsCache.delete(key);
    }
  }
};

/**
 * Helper to clear the entire analytics cache (useful in tests).
 */
export const clearAnalyticsCache = () => {
  analyticsCache.clear();
};

/**
 * Generates an ascending array of N continuous IST month strings (YYYY-MM)
 * ending with the month of clockDate.
 *
 * @param {Date} clockDate
 * @param {number} count
 * @returns {string[]} Array of YYYY-MM strings
 */
export const getMonthlyBucketsList = (clockDate = getNow(), count = 6) => {
  const currentIst = istDateString(clockDate); // "YYYY-MM-DD"
  const [currYear, currMonth] = currentIst.slice(0, 7).split('-').map(Number);
  const list = [];
  for (let i = count - 1; i >= 0; i--) {
    let year = currYear;
    let month = currMonth - i;
    while (month <= 0) {
      month += 12;
      year -= 1;
    }
    const monthStr = `${year}-${String(month).padStart(2, '0')}`;
    list.push(monthStr);
  }
  return list;
};

/**
 * Retrieves premium personal analytics data for a student.
 * Aggregates across Projects, Feedbacks, CoinLedger, and ActivityDays.
 * Results are cached in memory for 5 minutes.
 *
 * @param {string|import('mongoose').Types.ObjectId} userId
 * @param {Object} [options]
 * @param {number} [options.months=6]
 * @param {Date} [options.clock=null]
 * @returns {Promise<Object>}
 */
export const getPersonalAnalytics = async (userId, { months = 6, clock = null } = {}) => {
  const sanitizedMonths = Math.max(1, Math.min(12, Number(months) || 6));
  const currentTime = clock instanceof Date ? clock : (clock ? new Date(clock) : getNow());
  const cacheKey = `${String(userId)}:${sanitizedMonths}`;

  // Check in-memory cache
  const cached = analyticsCache.get(cacheKey);
  if (cached && currentTime.getTime() < cached.expiresAt) {
    return JSON.parse(JSON.stringify(cached.data));
  }

  const studentObjectId = typeof userId === 'string' ? new mongoose.Types.ObjectId(userId) : userId;
  const monthsList = getMonthlyBucketsList(currentTime, sanitizedMonths);
  const earliestMonth = monthsList[0];
  const earliestDate = new Date(`${earliestMonth}-01T00:00:00.000+05:30`);

  // Run aggregations in parallel
  const [
    tasksAgg,
    ratingAgg,
    ledgerAgg,
    activityAgg,
    sdgAgg,
    allCompletedAgg,
    allRatingAgg,
    streakInfo,
  ] = await Promise.all([
    // 1. Monthly tasks completed and estimated effort hours
    Project.aggregate([
      {
        $match: {
          $or: [{ assignedTo: studentObjectId }, { team: studentObjectId }],
          status: { $in: ['Accepted', 'Closed'] },
          $expr: {
            $gte: [{ $ifNull: ['$acceptedAt', '$updatedAt'] }, earliestDate],
          },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m',
              date: { $ifNull: ['$acceptedAt', '$updatedAt'] },
              timezone: 'Asia/Kolkata',
            },
          },
          tasksCompleted: { $sum: 1 },
          estimatedHours: { $sum: { $ifNull: ['$scopeCard.effortHours', 0] } },
        },
      },
    ]),

    // 2. Monthly average rating received
    Feedback.aggregate([
      {
        $match: {
          toUserId: studentObjectId,
          revealedAt: { $ne: null, $gte: earliestDate },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m',
              date: '$revealedAt',
              timezone: 'Asia/Kolkata',
            },
          },
          averageRatingReceived: { $avg: '$overall' },
        },
      },
    ]),

    // 3. Monthly coins earned and coins spent
    CoinLedger.aggregate([
      {
        $match: {
          userId: studentObjectId,
          createdAt: { $gte: earliestDate },
          type: { $in: ['earn', 'spend'] },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m',
              date: '$createdAt',
              timezone: 'Asia/Kolkata',
            },
          },
          coinsEarned: {
            $sum: {
              $cond: [{ $eq: ['$type', 'earn'] }, '$delta', 0],
            },
          },
          coinsSpent: {
            $sum: {
              $cond: [{ $eq: ['$type', 'spend'] }, { $abs: '$delta' }, 0],
            },
          },
        },
      },
    ]),

    // 4. Monthly active days
    ActivityDay.aggregate([
      {
        $match: {
          userId: studentObjectId,
          date: { $gte: `${earliestMonth}-01` },
          $or: [{ count: { $gt: 0 } }, { freezeUsed: true }],
        },
      },
      {
        $group: {
          _id: { $substr: ['$date', 0, 7] },
          activeDays: { $sum: 1 },
        },
      },
    ]),

    // 5. SDG counts across all completed tasks
    Project.aggregate([
      {
        $match: {
          $or: [{ assignedTo: studentObjectId }, { team: studentObjectId }],
          status: { $in: ['Accepted', 'Closed'] },
        },
      },
      { $unwind: '$scopeCard.sdgTags' },
      {
        $group: {
          _id: '$scopeCard.sdgTags',
          count: { $sum: 1 },
        },
      },
    ]),

    // 6. Summary: total tasks completed & total estimated hours (all time)
    Project.aggregate([
      {
        $match: {
          $or: [{ assignedTo: studentObjectId }, { team: studentObjectId }],
          status: { $in: ['Accepted', 'Closed'] },
        },
      },
      {
        $group: {
          _id: null,
          totalTasks: { $sum: 1 },
          totalHours: { $sum: { $ifNull: ['$scopeCard.effortHours', 0] } },
        },
      },
    ]),

    // 7. Summary: overall average rating received (all time)
    Feedback.aggregate([
      {
        $match: {
          toUserId: studentObjectId,
          revealedAt: { $ne: null },
        },
      },
      {
        $group: {
          _id: null,
          averageRating: { $avg: '$overall' },
        },
      },
    ]),

    // 8. Summary: current streak
    getStreak(studentObjectId, currentTime).catch(() => ({ current: 0 })),
  ]);

  // Index aggregation results by month
  const taskMap = new Map();
  for (const item of tasksAgg) {
    if (item._id) taskMap.set(item._id, item);
  }

  const ratingMap = new Map();
  for (const item of ratingAgg) {
    if (item._id) ratingMap.set(item._id, item);
  }

  const ledgerMap = new Map();
  for (const item of ledgerAgg) {
    if (item._id) ledgerMap.set(item._id, item);
  }

  const activityMap = new Map();
  for (const item of activityAgg) {
    if (item._id) activityMap.set(item._id, item);
  }

  // Build continuous monthly buckets (zeros for empty months)
  const monthlyBuckets = monthsList.map((month) => {
    const taskData = taskMap.get(month) || { tasksCompleted: 0, estimatedHours: 0 };
    const ratingData = ratingMap.get(month) || { averageRatingReceived: 0 };
    const ledgerData = ledgerMap.get(month) || { coinsEarned: 0, coinsSpent: 0 };
    const activityData = activityMap.get(month) || { activeDays: 0 };

    const avgRating = ratingData.averageRatingReceived
      ? Math.round(ratingData.averageRatingReceived * 100) / 100
      : 0;

    return {
      month,
      tasksCompleted: taskData.tasksCompleted || 0,
      estimatedHours: taskData.estimatedHours || 0,
      averageRatingReceived: avgRating,
      coinsEarned: ledgerData.coinsEarned || 0,
      coinsSpent: ledgerData.coinsSpent || 0,
      activeDaysPerMonth: activityData.activeDays || 0,
      activeDays: activityData.activeDays || 0,
    };
  });

  // Build SDG split object (1-17 initialized to 0)
  const sdgSplit = {};
  for (let i = 1; i <= 17; i++) {
    sdgSplit[i] = 0;
  }
  for (const item of sdgAgg) {
    const sdgNum = Number(item._id);
    if (sdgNum >= 1 && sdgNum <= 17) {
      sdgSplit[sdgNum] = item.count;
    }
  }

  // Summary cards
  const totalTasks = allCompletedAgg[0]?.totalTasks || 0;
  const totalHours = allCompletedAgg[0]?.totalHours || 0;
  const averageRating = allRatingAgg[0]?.averageRating
    ? Math.round(allRatingAgg[0].averageRating * 100) / 100
    : 0;
  const currentStreak = streakInfo?.current || 0;

  const summaryCards = {
    totalTasks,
    totalHours,
    averageRating,
    currentStreak,
  };

  const result = {
    monthlyBuckets,
    monthly: monthlyBuckets,
    sdgSplit,
    summaryCards,
    summary: summaryCards,
    hoursBasis: 'estimated_from_scope_cards',
    hoursLabel: 'Estimated from Scope Cards',
  };

  // Cache in memory for 5 minutes
  analyticsCache.set(cacheKey, {
    data: result,
    expiresAt: currentTime.getTime() + CACHE_TTL_MS,
  });

  return result;
};

export default {
  getPersonalAnalytics,
  invalidateAnalyticsCache,
  clearAnalyticsCache,
  getMonthlyBucketsList,
};
