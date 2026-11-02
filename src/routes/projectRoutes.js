import express from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import { requireVerifiedOrg } from '../middleware/requireVerifiedOrg.js';
import { validate } from '../middleware/validate.js';
import { draftProjectSchema, projectSearchQuerySchema } from '../validators/projectValidators.js';
import {
  createDraft,
  updateProject,
  publishProject,
  deleteProject,
  getProjectById,
  searchProjects,
} from '../controllers/projectController.js';

const router = express.Router();

// Project routes
router.get(
  '/',
  authenticate,
  validate(projectSearchQuerySchema, 'query'),
  searchProjects
);

router.post(
  '/',
  authenticate,
  requireRole('requester'),
  requireVerifiedOrg,
  validate(draftProjectSchema),
  createDraft
);

router.get('/:id', authenticate, getProjectById);

router.put(
  '/:id',
  authenticate,
  requireRole('requester'),
  requireVerifiedOrg,
  validate(draftProjectSchema),
  updateProject
);

router.post(
  '/:id/publish',
  authenticate,
  requireRole('requester'),
  requireVerifiedOrg,
  publishProject
);

router.delete(
  '/:id',
  authenticate,
  requireRole('requester'),
  requireVerifiedOrg,
  deleteProject
);

export default router;
