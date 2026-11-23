import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { skillsQuerySchema } from '../validators/studentValidators.js';
import { getSkills } from '../controllers/studentController.js';
import { normalizeSkill } from '../services/skillNormalizer.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { z } from 'zod';

const router = Router();

const normalizeBodySchema = z.object({
  skill: z.string().min(1).max(100),
});

// GET /api/skills?q=&category=
router.get('/', validate(skillsQuerySchema, 'query'), getSkills);

// POST /api/skills/normalize
router.post(
  '/normalize',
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
