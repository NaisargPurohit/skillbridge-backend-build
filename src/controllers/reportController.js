import { asyncHandler } from '../utils/asyncHandler.js';
import { reportService } from '../services/reportService.js';

export const createReport = asyncHandler(async (req, res) => {
  const report = await reportService.createReport(req.user._id, req.body);
  return res.status(201).json({
    success: true,
    data: report,
  });
});

export const listReports = asyncHandler(async (req, res) => {
  const result = await reportService.listReports(req.query);
  return res.status(200).json({
    success: true,
    data: result,
  });
});

export const actionReport = asyncHandler(async (req, res) => {
  const report = await reportService.actionReport(req.params.id, req.user._id, req.body);
  return res.status(200).json({
    success: true,
    data: report,
  });
});

export default {
  createReport,
  listReports,
  actionReport,
};
