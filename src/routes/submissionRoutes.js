import express from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { patchSubmissionSchema } from '../validators/submissionValidators.js';
import { reviewSubmission } from '../controllers/submissionController.js';

const router = express.Router();

router.patch(
  '/:id',
  authenticate,
  requireRole('requester'),
  validate(patchSubmissionSchema),
  reviewSubmission
);

export default router;

