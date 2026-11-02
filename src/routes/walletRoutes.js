import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { walletHistoryQuerySchema } from '../validators/walletValidators.js';
import { getWallet, getWalletHistory } from '../controllers/walletController.js';

const router = Router();

// Wallet routes are strictly authenticated
router.use(authenticate);

router.get('/', getWallet);
router.get('/history', validate(walletHistoryQuerySchema, 'query'), getWalletHistory);

export default router;
