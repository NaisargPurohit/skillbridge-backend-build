import express from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import { requireVerifiedOrg } from '../middleware/requireVerifiedOrg.js';
import { requirePremium } from '../middleware/requirePremium.js';
import { validate } from '../middleware/validate.js';
import { draftProjectSchema, projectSearchQuerySchema } from '../validators/projectValidators.js';
import { applySchema } from '../validators/applicationValidators.js';
import { submitWorkSchema } from '../validators/submissionValidators.js';
import { submitFeedbackSchema } from '../validators/feedbackValidators.js';
import {
  createDraft,
  updateProject,
  publishProject,
  deleteProject,
  getProjectById,
  searchProjects,
  getProjectMatches,
  getProjectMatch,
  getProjectMatchFull,
} from '../controllers/projectController.js';
import {
  applyToProject,
  listProjectApplications,
} from '../controllers/applicationController.js';
import {
  submitWork,
  listSubmissions,
} from '../controllers/submissionController.js';
import {
  submitFeedback,
  getProjectFeedback,
} from '../controllers/feedbackController.js';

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

// Match endpoints for students
router.get('/matches', authenticate, requireRole('student'), getProjectMatches);
router.get('/:id/match', authenticate, requireRole('student'), getProjectMatch);
router.get(
  '/:id/match/full',
  authenticate,
  requireRole('student'),
  requirePremium('explainable_match'),
  getProjectMatchFull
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

// Application endpoints for a project
router.post(
  '/:id/apply',
  authenticate,
  requireRole('student'),
  validate(applySchema),
  applyToProject
);

router.get(
  '/:id/applications',
  authenticate,
  requireRole('requester'),
  listProjectApplications
);

// Submission endpoints for a project
router.post(
  '/:id/submit',
  authenticate,
  requireRole('student'),
  validate(submitWorkSchema),
  submitWork
);

router.get(
  '/:id/submissions',
  authenticate,
  listSubmissions
);

// Feedback endpoints for a project (blind two-way review)
router.post(
  '/:id/feedback',
  authenticate,
  validate(submitFeedbackSchema),
  submitFeedback
);

router.get(
  '/:id/feedback',
  authenticate,
  getProjectFeedback
);

export default router;
