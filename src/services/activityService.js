import { ActivityDay } from '../models/ActivityDay.js';
import { User } from '../models/User.js';
import { emit, EVENTS } from '../utils/events.js';
import { now, istDateString } from '../utils/time.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { ECONOMY } from '../config/economy.js';
import { isPremium } from './premiumService.js';
import * as ledgerService from './ledgerService.js';

/**
 * Returns previous day's IST date string (YYYY-MM-DD).
 *
 * @param {string} dateStr
 * @returns {string}
 */
export const getPrevDateString = (dateStr) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  const prevDate = new Date(Date.UTC(y, m - 1, d) - 86400000);
  return prevDate.toISOString().slice(0, 10);
};

/**
 * Returns next day's IST date string (YYYY-MM-DD).
 *
 * @param {string} dateStr
 * @returns {string}
 */
export const getNextDateString = (dateStr) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  const nextDate = new Date(Date.UTC(y, m - 1, d) + 86400000);
  return nextDate.toISOString().slice(0, 10);
};

/**
 * Records one active day idempotently and emits activity.logged.
 *
 * @param {string|import('mongoose').Types.ObjectId} userId
 * @param {string} action
 * @param {Date|string|number} [clockNow=null]
 * @returns {Promise<Object>} Created or updated ActivityDay record
 */
export const log = async (userId, action, clockNow = null) => {
  if (!userId) {
    throw new AppError(400, 'USER_ID_REQUIRED', 'userId is required to log activity');
  }

  const currentTime = clockNow instanceof Date ? clockNow : (clockNow ? new Date(clockNow) : now());
  const date = istDateString(currentTime);

  const update = {
    $setOnInsert: {
      userId,
      date,
      freezeUsed: false,
      createdAt: currentTime,
    },
    $inc: { count: 1 },
  };

  if (action && typeof action === 'string') {
    update.$push = { actions: action };
  }

  let record;
  try {
    record = await ActivityDay.findOneAndUpdate(
      { userId, date },
      update,
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  } catch (err) {
    if (err.code === 11000 || err.message?.includes('E11000')) {
      // Handle race condition on parallel upsert
      record = await ActivityDay.findOneAndUpdate(
        { userId, date },
        update,
        { new: true }
      );
    } else {
      throw err;
    }
  }

  emit(EVENTS.ACTIVITY_LOGGED, {
    userId: String(userId),
    date,
    action: action || null,
    count: record.count,
  });

  // Milestone awards: when log extends a streak to exactly 7 or 30, award coins
  try {
    const streakInfo = await getStreak(userId, currentTime);
    if (streakInfo.current === 7 || streakInfo.current === 30) {
      const startDate = await getStreakStartDate(userId, currentTime);
      const is7 = streakInfo.current === 7;
      const amount = is7 ? ECONOMY.STREAK_7_DAYS : ECONOMY.STREAK_30_DAYS;
      const reason = is7 ? 'streak_7' : 'streak_30';
      await ledgerService.earn(
        userId,
        amount,
        reason,
        startDate,
        { streakDays: streakInfo.current, startDate },
        { capped: false }
      );
    }
  } catch (err) {
    logger.error({ err: err.message, userId }, 'Failed to award streak milestone coins');
  }

  return record;
};

/**
 * Calculates the start date of the current uninterrupted streak chain.
 *
 * @param {string|import('mongoose').Types.ObjectId} userId
 * @param {Date|string|number} [clockNow=null]
 * @returns {Promise<string>} Start date in YYYY-MM-DD format
 */
export const getStreakStartDate = async (userId, clockNow = null) => {
  const currentTime = clockNow instanceof Date ? clockNow : (clockNow ? new Date(clockNow) : now());
  const todayStr = istDateString(currentTime);

  const activeDays = await ActivityDay.find({
    userId,
    date: { $lte: todayStr },
    $or: [{ count: { $gt: 0 } }, { freezeUsed: true }],
  })
    .sort({ date: 1 })
    .lean();

  const activeDatesSet = new Set(activeDays.map((d) => d.date));

  let checkDate = null;
  if (activeDatesSet.has(todayStr)) {
    checkDate = todayStr;
  } else {
    const yesterdayStr = getPrevDateString(todayStr);
    if (activeDatesSet.has(yesterdayStr)) {
      checkDate = yesterdayStr;
    }
  }

  if (!checkDate) return todayStr;

  let startDate = checkDate;
  while (activeDatesSet.has(getPrevDateString(startDate))) {
    startDate = getPrevDateString(startDate);
  }

  return startDate;
};

/**
 * Returns streak metrics for a user: { current, longest, activeToday, freezeAvailable, nextMilestone }.
 * A streak is consecutive IST days with at least one logged action or freezeUsed true.
 *
 * @param {string|import('mongoose').Types.ObjectId} userId
 * @param {Date|string|number} [clockNow=null]
 * @returns {Promise<{ current: number, longest: number, activeToday: boolean, freezeAvailable: boolean, nextMilestone: number|null }>}
 */
export const getStreak = async (userId, clockNow = null) => {
  if (!userId) {
    throw new AppError(400, 'USER_ID_REQUIRED', 'userId is required to get streak');
  }

  const currentTime = clockNow instanceof Date ? clockNow : (clockNow ? new Date(clockNow) : now());
  const todayStr = istDateString(currentTime);

  const activeDays = await ActivityDay.find({
    userId,
    date: { $lte: todayStr },
    $or: [{ count: { $gt: 0 } }, { freezeUsed: true }],
  })
    .sort({ date: 1 })
    .lean();

  const activeDatesSet = new Set(activeDays.map((d) => d.date));
  const activeToday = activeDatesSet.has(todayStr);

  // Calculate current streak
  let current = 0;
  let checkDate = null;

  if (activeToday) {
    checkDate = todayStr;
  } else {
    const yesterdayStr = getPrevDateString(todayStr);
    if (activeDatesSet.has(yesterdayStr)) {
      checkDate = yesterdayStr;
    }
  }

  if (checkDate) {
    while (activeDatesSet.has(checkDate)) {
      current += 1;
      checkDate = getPrevDateString(checkDate);
    }
  }

  // Calculate longest historical streak up to today
  let longest = 0;
  if (activeDays.length > 0) {
    longest = 1;
    let currentRun = 1;
    for (let i = 1; i < activeDays.length; i++) {
      const prevDate = activeDays[i - 1].date;
      const currDate = activeDays[i].date;
      if (currDate === prevDate) continue;

      if (getPrevDateString(currDate) === prevDate) {
        currentRun += 1;
        if (currentRun > longest) {
          longest = currentRun;
        }
      } else {
        currentRun = 1;
      }
    }
  }

  if (current > longest) {
    longest = current;
  }

  // Next milestone determination (7 or 30)
  let nextMilestone = null;
  if (current < 7) {
    nextMilestone = 7;
  } else if (current < 30) {
    nextMilestone = 30;
  } else {
    nextMilestone = null;
  }

  // Freeze available determination (premium user + hasn't used a freeze in current IST month)
  let freezeAvailable = false;
  try {
    const user = await User.findById(userId).lean();
    if (user && isPremium(user, currentTime)) {
      const targetMonth = todayStr.slice(0, 7);
      const monthStart = `${targetMonth}-01`;
      const monthEnd = `${targetMonth}-31`;
      const usedFreezeThisMonth = await ActivityDay.exists({
        userId,
        date: { $gte: monthStart, $lte: monthEnd },
        freezeUsed: true,
      });
      freezeAvailable = !usedFreezeThisMonth;
    }
  } catch {
    // Non-fatal if DB query fails in testing environments
  }

  return {
    current,
    longest,
    activeToday,
    freezeAvailable,
    nextMilestone,
  };
};

/**
 * Uses a streak freeze for a missed day (yesterday or the day before).
 * Enforces:
 * 1. Must be yesterday or the day before
 * 2. Day must have no logged activity
 * 3. Streak before that day must be at least 3
 * 4. Maximum 1 freeze per IST calendar month (409 FREEZE_LIMIT)
 *
 * @param {string|import('mongoose').Types.ObjectId} userId
 * @param {string} [specifiedDate=null]
 * @param {Date|string|number} [clockNow=null]
 * @returns {Promise<Object>} Updated streak and frozen day record
 */
export const freezeStreak = async (userId, specifiedDate = null, clockNow = null) => {
  if (!userId) {
    throw new AppError(400, 'USER_ID_REQUIRED', 'userId is required to freeze streak');
  }

  const currentTime = clockNow instanceof Date ? clockNow : (clockNow ? new Date(clockNow) : now());
  const todayStr = istDateString(currentTime);
  const yesterdayStr = getPrevDateString(todayStr);
  const dayBeforeYesterdayStr = getPrevDateString(yesterdayStr);

  let targetDay = specifiedDate;
  if (!targetDay) {
    // If not specified, look for an eligible missed day starting from yesterday, then day before
    const yesterdayDoc = await ActivityDay.findOne({ userId, date: yesterdayStr }).lean();
    if (!yesterdayDoc || (yesterdayDoc.count === 0 && !yesterdayDoc.freezeUsed)) {
      targetDay = yesterdayStr;
    } else {
      const dayBeforeDoc = await ActivityDay.findOne({ userId, date: dayBeforeYesterdayStr }).lean();
      if (!dayBeforeDoc || (dayBeforeDoc.count === 0 && !dayBeforeDoc.freezeUsed)) {
        targetDay = dayBeforeYesterdayStr;
      } else {
        throw new AppError(400, 'NO_MISSED_DAY', 'Neither yesterday nor the day before is a missed day');
      }
    }
  }

  if (targetDay !== yesterdayStr && targetDay !== dayBeforeYesterdayStr) {
    throw new AppError(400, 'INVALID_FREEZE_DATE', 'Freeze day must be yesterday or the day before');
  }

  // Check activity on target day
  const existingDayDoc = await ActivityDay.findOne({ userId, date: targetDay }).lean();
  if (existingDayDoc) {
    if (existingDayDoc.count > 0) {
      throw new AppError(400, 'DAY_HAS_ACTIVITY', 'Cannot freeze a day that already has logged activity');
    }
    if (existingDayDoc.freezeUsed) {
      throw new AppError(400, 'DAY_ALREADY_FROZEN', 'This day has already been frozen');
    }
  }

  // Check streak before that day: must be at least 3
  const dayBeforeTarget = getPrevDateString(targetDay);
  const priorActiveDays = await ActivityDay.find({
    userId,
    date: { $lte: dayBeforeTarget },
    $or: [{ count: { $gt: 0 } }, { freezeUsed: true }],
  })
    .sort({ date: 1 })
    .lean();

  const priorDatesSet = new Set(priorActiveDays.map((d) => d.date));
  let streakBefore = 0;
  let check = dayBeforeTarget;
  while (priorDatesSet.has(check)) {
    streakBefore += 1;
    check = getPrevDateString(check);
  }

  if (streakBefore < 3) {
    throw new AppError(400, 'STREAK_TOO_SHORT', 'The streak before the missed day must be at least 3');
  }

  // Check 1 freeze per IST calendar month (409 FREEZE_LIMIT)
  const targetMonth = targetDay.slice(0, 7);
  const monthStart = `${targetMonth}-01`;
  const monthEnd = `${targetMonth}-31`;

  const freezeUsedInMonth = await ActivityDay.findOne({
    userId,
    date: { $gte: monthStart, $lte: monthEnd },
    freezeUsed: true,
  });

  if (freezeUsedInMonth) {
    throw new AppError(409, 'FREEZE_LIMIT', 'Only one streak freeze is allowed per IST calendar month');
  }

  // Set ActivityDay.freezeUsed: true, creating day record if needed (count stays 0)
  await ActivityDay.findOneAndUpdate(
    { userId, date: targetDay },
    {
      $set: { freezeUsed: true },
      $setOnInsert: {
        userId,
        date: targetDay,
        count: 0,
        actions: [],
        createdAt: currentTime,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  const updatedStreak = await getStreak(userId, currentTime);

  return {
    frozenDate: targetDay,
    freezeUsed: true,
    currentStreak: updatedStreak.current,
    longestStreak: updatedStreak.longest,
  };
};

/**
 * Returns the days of a specified month with active flags and counts.
 *
 * @param {string|import('mongoose').Types.ObjectId} userId
 * @param {string} [monthStr=null] - Format 'YYYY-MM', defaults to current IST month
 * @param {Date|string|number} [clockNow=null]
 * @returns {Promise<{ month: string, days: Array<{ date: string, active: boolean, count: number, freezeUsed: boolean }> }>}
 */
export const getMonth = async (userId, monthStr = null, clockNow = null) => {
  if (!userId) {
    throw new AppError(400, 'USER_ID_REQUIRED', 'userId is required to get month');
  }

  const currentTime = clockNow instanceof Date ? clockNow : (clockNow ? new Date(clockNow) : now());
  const targetMonth = monthStr || istDateString(currentTime).slice(0, 7);

  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(targetMonth)) {
    throw new AppError(400, 'INVALID_MONTH_FORMAT', 'Month must be in YYYY-MM format');
  }

  const [year, month] = targetMonth.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const startDate = `${targetMonth}-01`;
  const endDate = `${targetMonth}-${String(daysInMonth).padStart(2, '0')}`;

  const docs = await ActivityDay.find({
    userId,
    date: { $gte: startDate, $lte: endDate },
  }).lean();

  const map = new Map(docs.map((d) => [d.date, d]));

  const days = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const date = `${targetMonth}-${String(d).padStart(2, '0')}`;
    const record = map.get(date);
    const count = record ? record.count || 0 : 0;
    const freezeUsed = record ? Boolean(record.freezeUsed) : false;
    const active = count > 0 || freezeUsed;

    days.push({
      date,
      active,
      count,
      freezeUsed,
    });
  }

  const result = {
    month: targetMonth,
    days,
    length: days.length,
    [Symbol.iterator]: function* () {
      yield* this.days;
    },
    forEach: days.forEach.bind(days),
    map: days.map.bind(days),
    find: days.find.bind(days),
    filter: days.filter.bind(days),
  };

  return result;
};

export default {
  log,
  getStreak,
  getMonth,
  getPrevDateString,
  getNextDateString,
  getStreakStartDate,
  freezeStreak,
};
