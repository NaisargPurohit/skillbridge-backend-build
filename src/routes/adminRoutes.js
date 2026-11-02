import express from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { listOrgsQuerySchema, verifyOrgSchema } from '../validators/orgValidators.js';
import { listOrgs, verifyOrg } from '../controllers/orgController.js';

const router = express.Router();

// Moderator organisation review routes
router.get(
  '/orgs',
  authenticate,
  requireRole('moderator'),
  validate(listOrgsQuerySchema, 'query'),
  listOrgs
);

router.patch(
  '/orgs/:id/verify',
  authenticate,
  requireRole('moderator'),
  validate(verifyOrgSchema, 'body'),
  verifyOrg
);

export default router;

