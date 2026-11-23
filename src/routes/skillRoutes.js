import { Router } from 'express';
import express from 'express';
import { validate } from '../middleware/validate.js';
import { authenticate } from '../middleware/auth.js';
import { aiLimiter } from '../middleware/rateLimit.js';
import { skillsQuerySchema } from '../validators/studentValidators.js';
import { getSkills } from '../controllers/studentController.js';
import { normalizeSkill } from '../services/skillNormalizer.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { z } from 'zod';

const router = Router();

const normalizeBodySchema = z.object({
  skill: z.string().trim().min(1).max(100),
});

const aiLimiterMiddleware =
  typeof aiLimiter === 'function' && aiLimiter.length === 3 ? aiLimiter : aiLimiter();

// GET /api/skills?q=&category=
router.get('/', validate(skillsQuerySchema, 'query'), getSkills);

// POST /api/skills/normalize
router.post(
  '/normalize',
  express.json({ limit: '10kb' }),
  authenticate,
  aiLimiterMiddleware,
  validate(normalizeBodySchema, 'body'),
  asyncHandler(async (req, res) => {
    const result = await normalizeSkill(req.body.skill);
    return res.status(200).json({
      success: true,
      data: result,
    });
  })
);

export default router;
