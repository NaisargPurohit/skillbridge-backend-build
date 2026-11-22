import { Router } from 'express';
import {
  getDisclosures,
  getRetention,
  exportData,
  deleteUserAccount,
} from '../controllers/privacyController.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { deleteAccountSchema } from '../validators/privacyValidators.js';

const router = Router();

// Public privacy disclosures
router.get('/disclosures', getDisclosures);

// Public retention policy
router.get('/retention', getRetention);

// Authenticated personal data export
router.get('/export', authenticate, exportData);

// Authenticated account deletion and anonymization
router.post('/delete-account', authenticate, validate(deleteAccountSchema), deleteUserAccount);

export default router;
