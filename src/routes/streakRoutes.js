import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { requirePremium } from '../middleware/requirePremium.js';
import { validate } from '../middleware/validate.js';
import { streakCalendarQuerySchema, streakFreezeSchema } from '../validators/streakValidators.js';
import { getStreak, getCalendar, freezeStreak } from '../controllers/streakController.js';

const router = Router();

// Streak routes are strictly authenticated
router.use(authenticate);

router.get('/', getStreak);
router.get('/calendar', validate(streakCalendarQuerySchema, 'query'), getCalendar);
router.post(
  '/freeze',
  requirePremium('streak_freeze'),
  validate(streakFreezeSchema, 'body'),
  freezeStreak
);

export default router;
