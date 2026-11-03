import express from 'express';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { reportLimiter } from '../middleware/rateLimit.js';
import { createReportSchema } from '../validators/reportValidators.js';
import { createReport } from '../controllers/reportController.js';

const router = express.Router();

// Report creation endpoint for any authenticated user
router.post(
  '/',
  authenticate,
  reportLimiter(),
  validate(createReportSchema, 'body'),
  createReport
);

export default router;
