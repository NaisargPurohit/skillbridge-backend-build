import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { skillsQuerySchema } from '../validators/studentValidators.js';
import { getSkills } from '../controllers/studentController.js';

const router = Router();

// GET /api/skills?q=&category=
router.get('/', validate(skillsQuerySchema, 'query'), getSkills);

export default router;
