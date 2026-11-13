import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { purchasePassSchema } from '../validators/premiumValidators.js';
import { getStatus, getPricing, purchase } from '../controllers/premiumController.js';

const router = Router();

router.get('/pricing', getPricing);
router.get('/status', authenticate, getStatus);
router.post('/purchase', authenticate, validate(purchasePassSchema, 'body'), purchase);

export default router;
