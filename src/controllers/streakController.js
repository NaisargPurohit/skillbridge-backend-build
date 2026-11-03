import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import * as activityService from '../services/activityService.js';

/**
 * Retrieves streak statistics for the authenticated user.
 * GET /api/streak
 */
export const getStreak = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const streak = await activityService.getStreak(userId);
  return ok(res, streak);
});

/**
 * Retrieves activity calendar for a specific month.
 * GET /api/streak/calendar?month=YYYY-MM
 */
export const getCalendar = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const month = req.query.month;
  const calendar = await activityService.getMonth(userId, month);
  return ok(res, calendar);
});

export default {
  getStreak,
  getCalendar,
};
