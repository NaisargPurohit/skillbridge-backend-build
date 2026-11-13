import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { getMyStakesController } from '../controllers/stakeController.js';

const router = Router();

router.get('/me', authenticate, getMyStakesController);

export default router;
