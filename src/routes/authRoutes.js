import express from 'express';
import { validate } from '../middleware/validate.js';
import {
  registerSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  googleAuthSchema,
} from '../validators/authValidators.js';
import { authLimiter } from '../middleware/rateLimit.js';
import { verifyCaptcha } from '../middleware/verifyCaptcha.js';
import {
  register,
  login,
  googleAuth,
  logout,
  forgotPassword,
  resetPassword,
} from '../controllers/authController.js';

const router = express.Router();

router.post('/register', verifyCaptcha, validate(registerSchema), register);
router.post('/login', authLimiter(), validate(loginSchema), login);
router.post('/google', authLimiter(), validate(googleAuthSchema), googleAuth);
router.post('/logout', logout);
router.post(
  '/forgot-password',
  authLimiter(),
  verifyCaptcha,
  validate(forgotPasswordSchema),
  forgotPassword
);
router.post('/reset-password', validate(resetPasswordSchema), resetPassword);

export default router;
