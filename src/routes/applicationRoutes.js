import express from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { patchApplicationSchema } from '../validators/applicationValidators.js';
import {
  withdrawApplication,
  patchApplication,
  boostApplication,
  confirmTeamInvite,
} from '../controllers/applicationController.js';

const router = express.Router();

router.delete('/:id', authenticate, withdrawApplication);

router.post('/:id/confirm', authenticate, requireRole('student'), confirmTeamInvite);

router.post('/:id/boost', authenticate, boostApplication);

router.patch(
  '/:id',
  authenticate,
  requireRole('requester'),
  validate(patchApplicationSchema),
  patchApplication
);

export default router;
