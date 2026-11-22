import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import { requirePremium } from '../middleware/requirePremium.js';
import { validate } from '../middleware/validate.js';
import {
  create,
  list,
  update,
  remove,
} from '../controllers/savedSearchController.js';
import {
  createSavedSearchSchema,
  patchSavedSearchSchema,
} from '../validators/savedSearchValidators.js';

const router = Router();

// Student-only endpoints, protected by active 'saved_searches' premium pass
router.use(authenticate, requireRole('student'), requirePremium('saved_searches'));

router.post('/', validate(createSavedSearchSchema, 'body'), create);
router.get('/', list);
router.patch('/:id', validate(patchSavedSearchSchema, 'body'), update);
router.delete('/:id', remove);

export default router;
