import { asyncHandler } from '../utils/asyncHandler.js';
import { adminService } from '../services/adminService.js';

export const getAuditLogs = asyncHandler(async (req, res) => {
  const result = await adminService.listAuditLogs(req.query);
  return res.status(200).json({
    success: true,
    data: result,
  });
});

export const getAdminStats = asyncHandler(async (req, res) => {
  const stats = await adminService.getStats();
  return res.status(200).json({
    success: true,
    data: stats,
  });
});

export const getLlmUsageStats = asyncHandler(async (req, res) => {
  const stats = await adminService.getLlmUsageStats(req.query);
  return res.status(200).json({
    success: true,
    data: stats,
  });
});

export default {
  getAuditLogs,
  getAdminStats,
  getLlmUsageStats,
};
