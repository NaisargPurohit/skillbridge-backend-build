import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import { requirePremium } from '../middleware/requirePremium.js';
import { validate } from '../middleware/validate.js';
import { getSummary, getViews, getPersonalAnalytics } from '../controllers/insightController.js';
import { analyticsQuerySchema } from '../validators/insightValidators.js';

const router = Router();

// Student-only insights endpoints
router.get(
  '/profile-views/summary',
  authenticate,
  requireRole('student'),
  getSummary
);

router.get(
  '/profile-views',
  authenticate,
  requireRole('student'),
  requirePremium('profile_views'),
  getViews
);

router.get(
  '/analytics',
  authenticate,
  requireRole('student'),
  requirePremium('analytics'),
  validate(analyticsQuerySchema, 'query'),
  getPersonalAnalytics
);

export default router;

