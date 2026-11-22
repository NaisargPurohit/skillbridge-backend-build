import express from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import { requirePremium } from '../middleware/requirePremium.js';
import { requireVerifiedOrg } from '../middleware/requireVerifiedOrg.js';
import { aiLimiter } from '../middleware/rateLimit.js';
import { validate } from '../middleware/validate.js';
import {
  chatSchema,
  proposalSchema,
  scopeCardSchema,
  roadmapSchema,
  resumeSchema,
} from '../validators/aiValidators.js';
import {
  chat,
  getSession,
  deleteSession,
  createProposalDraft,
  createScopeCardDraft,
  createRoadmap,
  createResumeDraft,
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

// AI Scope Card Builder endpoint
router.post(
  '/scope-card',
  authenticate,
  requireRole('requester'),
  requireVerifiedOrg,
  aiLimiterMiddleware,
  validate(scopeCardSchema, 'body'),
  createScopeCardDraft
);

// AI Skill Gap Roadmap endpoint
router.post(
  '/roadmap',
  authenticate,
  requireRole('student'),
  requirePremium('roadmap'),
  aiLimiterMiddleware,
  validate(roadmapSchema, 'body'),
  createRoadmap
);

// AI Resume and LinkedIn Generator endpoint
router.post(
  '/resume',
  authenticate,
  requireRole('student'),
  requirePremium('resume'),
  aiLimiterMiddleware,
  validate(resumeSchema, 'body'),
  createResumeDraft
);

export default router;
