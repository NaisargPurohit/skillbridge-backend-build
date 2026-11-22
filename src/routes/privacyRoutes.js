import { Router } from 'express';
import { getDisclosures } from '../controllers/privacyController.js';

const router = Router();

// Public privacy disclosures
router.get('/disclosures', getDisclosures);

export default router;

