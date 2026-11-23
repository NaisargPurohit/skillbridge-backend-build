import { asyncHandler } from '../utils/asyncHandler.js';
import { adminService } from '../services/adminService.js';
import { generateAiReportData, toCsv } from '../../scripts/aiReport.mjs';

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

export const getAiReport = asyncHandler(async (req, res) => {
  const { from, to, format } = req.query;
  const report = await generateAiReportData({ from, to });

  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="ai-report.csv"');
    return res.status(200).send(toCsv(report));
  }

  return res.status(200).json({
    success: true,
    data: report,
  });
});

export default {
  getAuditLogs,
  getAdminStats,
  getLlmUsageStats,
  getAiReport,
};
