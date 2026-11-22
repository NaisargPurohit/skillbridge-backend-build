import express from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import { requirePremium } from '../middleware/requirePremium.js';
import { aiLimiter } from '../middleware/rateLimit.js';
import { validate } from '../middleware/validate.js';
import { chatSchema, proposalSchema } from '../validators/aiValidators.js';
import {
  chat,
  getSession,
  deleteSession,
  createProposalDraft,
} from '../controllers/aiController.js';

const router = express.Router();

// Support aiLimiter whether passed as function invocation or middleware
const aiLimiterMiddleware =
  typeof aiLimiter === 'function' && aiLimiter.length === 3 ? aiLimiter : aiLimiter();

// AI FAQ help chatbot endpoints
router.post('/chat', authenticate, aiLimiterMiddleware, validate(chatSchema, 'body'), chat);

router.get('/chat/:sessionId', authenticate, getSession);

router.delete('/chat/:sessionId', authenticate, deleteSession);

// AI Proposal Helper endpoint
router.post(
  '/proposal',
  authenticate,
  requireRole('student'),
  requirePremium('proposal_helper'),
  aiLimiterMiddleware,
  validate(proposalSchema, 'body'),
  createProposalDraft
);

export default router;
