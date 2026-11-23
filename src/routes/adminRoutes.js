import express from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { listOrgsQuerySchema, verifyOrgSchema } from '../validators/orgValidators.js';
import { listOrgs, verifyOrg } from '../controllers/orgController.js';
import {
  listReportsQuerySchema,
  actionReportSchema,
  listAuditQuerySchema,
  listLlmUsageQuerySchema,
} from '../validators/reportValidators.js';
import { listReports, actionReport } from '../controllers/reportController.js';
import { getAuditLogs, getAdminStats, getLlmUsageStats, getAiReport } from '../controllers/adminController.js';

const router = express.Router();

// Moderator organisation review routes
router.get(
  '/orgs',
  authenticate,
  requireRole('moderator'),
  validate(listOrgsQuerySchema, 'query'),
  listOrgs
);

router.patch(
  '/orgs/:id/verify',
  authenticate,
  requireRole('moderator'),
  validate(verifyOrgSchema, 'body'),
  verifyOrg
);

// Moderator report routes
router.get(
  '/reports',
  authenticate,
  requireRole('moderator'),
  validate(listReportsQuerySchema, 'query'),
  listReports
);

router.patch(
  '/reports/:id',
  authenticate,
  requireRole('moderator'),
  validate(actionReportSchema, 'body'),
  actionReport
);

// Moderator audit log route
router.get(
  '/audit',
  authenticate,
  requireRole('moderator'),
  validate(listAuditQuerySchema, 'query'),
  getAuditLogs
);

// Moderator stats route
router.get(
  '/stats',
  authenticate,
  requireRole('moderator'),
  getAdminStats
);

// Moderator LLM usage monitoring route
router.get(
  '/llm-usage',
  authenticate,
  requireRole('moderator'),
  validate(listLlmUsageQuerySchema, 'query'),
  getLlmUsageStats
);

// Moderator AI Report route
router.get(
  '/ai-report',
  authenticate,
  requireRole('moderator'),
  getAiReport
);

// Moderator data integrity health signal route
router.get(
  '/integrity',
  authenticate,
  requireRole('moderator'),
  async (req, res, next) => {
    try {
      const { runChecks } = await import('../../scripts/integrityCheck.mjs');
      const result = await runChecks();
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
