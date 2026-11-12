import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import { getStudentDashboard as getStudentDashboardService, getRequesterDashboard as getRequesterDashboardService } from '../services/dashboardService.js';

/**
 * Controller: GET /api/dashboard/student
 * Returns aggregate metrics for the authenticated student.
 */
export const getStudentDashboard = asyncHandler(async (req, res) => {
  const data = await getStudentDashboardService(req.user);
  return ok(res, data, 200);
});

/**
 * Controller: GET /api/dashboard/requester
 * Returns aggregate metrics for the authenticated requester.
 */
export const getRequesterDashboard = asyncHandler(async (req, res) => {
  const data = await getRequesterDashboardService(req.user);
  return ok(res, data, 200);
});

export default {
  getStudentDashboard,
  getRequesterDashboard,
};
