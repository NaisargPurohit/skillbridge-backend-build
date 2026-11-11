import { Router } from 'express';
import { authenticate, optionalAuth } from '../middleware/auth.js';
import {
  getMyPassport,
  getMyPassportPdf,
  getPassportByUserId,
  getPassportPdf,
} from '../controllers/passportController.js';

const router = Router();

// Authenticated student's own passport
router.get('/me', authenticate, getMyPassport);
router.get('/me/pdf', authenticate, getMyPassportPdf);

// Public or privileged student passport by ID
router.get('/:userId/pdf', optionalAuth, getPassportPdf);
router.get('/:userId', optionalAuth, getPassportByUserId);

export default router;

