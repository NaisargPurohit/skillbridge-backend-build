import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import * as insightService from '../services/insightService.js';
import * as analyticsService from '../services/analyticsService.js';

/**
 * Controller: Get summary counts of profile views (last 7d and 30d) and lock status.
 * GET /api/insights/profile-views/summary
 */
export const getSummary = asyncHandler(async (req, res) => {
  const summary = await insightService.getProfileViewsSummary(req.user._id, req.user);
  return ok(res, summary);
});

/**
 * Controller: Get paginated list of profile views for premium students.
 * GET /api/insights/profile-views
 */
export const getViews = asyncHandler(async (req, res) => {
  const result = await insightService.getProfileViewsList(req.user._id, req.query);
  return ok(res, result);
});

/**
 * Controller: Get personal analytics for premium students.
 * GET /api/insights/analytics?months=6
 */
export const getPersonalAnalytics = asyncHandler(async (req, res) => {
  const result = await analyticsService.getPersonalAnalytics(req.user._id, {
    months: req.query.months,
  });
  return ok(res, result);
});

export default {
  getSummary,
  getViews,
  getPersonalAnalytics,
};

