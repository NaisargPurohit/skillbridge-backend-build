import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { streakCalendarQuerySchema } from '../validators/streakValidators.js';
import { getStreak, getCalendar } from '../controllers/streakController.js';

const router = Router();

// Streak routes are strictly authenticated
router.use(authenticate);

router.get('/', getStreak);
router.get('/calendar', validate(streakCalendarQuerySchema, 'query'), getCalendar);

export default router;
