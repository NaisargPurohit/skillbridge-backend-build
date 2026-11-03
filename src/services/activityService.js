import { ActivityDay } from '../models/ActivityDay.js';
import { emit, EVENTS } from '../utils/events.js';
import { now, istDateString } from '../utils/time.js';
import { AppError } from '../utils/errors.js';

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

  return record;
};

/**
 * Returns streak metrics for a user: { current, longest, activeToday }.
 * A streak is consecutive IST days with at least one logged action or freezeUsed true.
 *
 * @param {string|import('mongoose').Types.ObjectId} userId
 * @param {Date|string|number} [clockNow=null]
 * @returns {Promise<{ current: number, longest: number, activeToday: boolean }>}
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

  return {
    current,
    longest,
    activeToday,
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
};
