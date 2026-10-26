import express from 'express';
import { validate } from '../middleware/validate.js';
import { registerSchema, loginSchema } from '../validators/authValidators.js';
import { authLimiter } from '../middleware/rateLimit.js';
import { register, login, logout } from '../controllers/authController.js';

const router = express.Router();

router.post('/register', validate(registerSchema), register);
router.post('/login', authLimiter(), validate(loginSchema), login);
router.post('/logout', logout);

export default router;
