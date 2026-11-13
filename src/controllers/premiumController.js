import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/errors.js';
import { User } from '../models/User.js';
import { isPremium, purchasePass } from '../services/premiumService.js';
import { PREMIUM_PLANS, PREMIUM_FEATURES } from '../config/premiumFeatures.js';

/**
 * GET /api/premium/status
 * Returns current user's premium status, expiration, and coin balance.
 */
export const getStatus = asyncHandler(async (req, res) => {
  const userId = req.user.sub || req.user._id || req.user.id;
  const user = await User.findById(userId).select('premiumUntil coinBalance');
  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  }

  res.json({
    success: true,
    data: {
      isPremium: isPremium(user),
      premiumUntil: user.premiumUntil,
      balance: user.coinBalance,
    },
  });
});

/**
 * GET /api/premium/pricing
 * Returns list of available premium plans and features.
 */
export const getPricing = asyncHandler(async (req, res) => {
  res.json({
    success: true,
    data: {
      plans: PREMIUM_PLANS,
      features: PREMIUM_FEATURES,
    },
  });
});

/**
 * POST /api/premium/purchase
 * Purchases or extends a premium pass with SkillCoins.
 * Requires Idempotency-Key header.
 */
export const purchase = asyncHandler(async (req, res) => {
  const idempotencyKey = req.headers['idempotency-key'];
  if (!idempotencyKey || typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
    throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key header is required');
  }

  const userId = req.user.sub || req.user._id || req.user.id;
  const result = await purchasePass(userId, req.body.plan, idempotencyKey.trim());

  res.status(200).json({
    success: true,
    data: result,
  });
});

export default {
  getStatus,
  getPricing,
  purchase,
};
