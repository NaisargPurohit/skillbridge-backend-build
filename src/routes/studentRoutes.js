import { Router } from 'express';
import { authenticate, optionalAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  updateStudentProfileSchema,
  updateVisibilitySchema,
  getStudentProfileQuerySchema,
} from '../validators/studentValidators.js';
import {
  getMyProfile,
  updateMyProfile,
  updateMyVisibility,
  getStudentById,
} from '../controllers/studentController.js';

const router = Router();

// Student self-management endpoints (students only)
router.get('/me', authenticate, requireRole('student'), getMyProfile);
router.put('/me', authenticate, requireRole('student'), validate(updateStudentProfileSchema), updateMyProfile);
router.patch(
  '/me/visibility',
  authenticate,
  requireRole('student'),
  validate(updateVisibilitySchema),
  updateMyVisibility
);

// Public student profile endpoint
router.get('/:id', optionalAuth, validate(getStudentProfileQuerySchema, 'query'), getStudentById);

export default router;
