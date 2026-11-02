import express from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { createOrgSchema, updateOrgSchema } from '../validators/orgValidators.js';
import { createOrg, getMyOrg, updateMyOrg } from '../controllers/orgController.js';

const router = express.Router();

// Requester organisation routes
router.post('/', authenticate, requireRole('requester'), validate(createOrgSchema), createOrg);
router.get('/me', authenticate, requireRole('requester'), getMyOrg);
router.put('/me', authenticate, requireRole('requester'), validate(updateOrgSchema), updateMyOrg);

export default router;

