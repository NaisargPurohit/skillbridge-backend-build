import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import { requirePremium } from '../middleware/requirePremium.js';
import { getSummary, getViews } from '../controllers/insightController.js';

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

export default router;

