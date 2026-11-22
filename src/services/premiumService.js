import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { CoinLedger } from '../models/CoinLedger.js';
import { spend } from './ledgerService.js';
import { ECONOMY } from '../config/economy.js';
import { AppError } from '../utils/errors.js';
import { emit, EVENTS } from '../utils/events.js';
import { now as getNow } from '../utils/time.js';

const PLAN_MAP = Object.freeze({
  '7d': {
    coins: ECONOMY.PREMIUM_PASS_7_DAYS_COST,
    durationMs: 7 * 24 * 60 * 60 * 1000,
  },
  '30d': {
    coins: ECONOMY.PREMIUM_PASS_30_DAYS_COST,
    durationMs: 30 * 24 * 60 * 60 * 1000,
  },
});

/**
 * Checks whether a user has an active premium pass at the specified time.
 * Reads premiumUntil strictly from the user record against the injected/current clock.
 *
 * @param {Object} user
 * @param {Date|string|number} [clock=null]
 * @returns {boolean}
 */
export const isPremium = (user, clock = null) => {
  if (!user || !user.premiumUntil) return false;
  const current = clock ? new Date(clock) : getNow();
  return new Date(user.premiumUntil).getTime() > current.getTime();
};

/**
 * Purchases a premium pass ('7d' or '30d') using SkillCoins.
 * Spends coins via ledgerService.spend and extends User.premiumUntil in one transaction.
 *
 * @param {string|mongoose.Types.ObjectId} userId
 * @param {'7d'|'30d'} plan
 * @param {string} idempotencyKey
 * @param {Date|string|number} [clock=null]
 * @returns {Promise<{ isPremium: boolean, premiumUntil: Date, balance: number, replayed?: boolean }>}
 */
export const purchasePass = async (userId, plan, idempotencyKey, clock = null) => {
  const planInfo = PLAN_MAP[plan];
  if (!planInfo) {
    throw new AppError(400, 'INVALID_PLAN', 'Invalid plan. Allowed plans are 7d and 30d');
  }
  if (!idempotencyKey || typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
    throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key header is required');
  }

  const session = await mongoose.startSession();
  let result;
  let isNewPurchase = false;

  try {
    await session.withTransaction(async () => {
      // Check if this idempotency key has already been used for a premium pass
      const existingLedger = await CoinLedger.findOne({
        userId,
        reason: 'premium_pass',
        refId: idempotencyKey,
      }).session(session);

      if (existingLedger) {
        const user = await User.findById(userId).session(session);
        if (!user) {
          throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
        }
        result = {
          isPremium: isPremium(user, clock),
          premiumUntil: user.premiumUntil,
          balance: user.coinBalance,
          replayed: true,
        };
        return;
      }

      // Spend coins within this transaction
      await spend(
        userId,
        planInfo.coins,
        'premium_pass',
        idempotencyKey,
        { plan },
        { session }
      );

      const user = await User.findById(userId).session(session);
      if (!user) {
        throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
      }

      const currentTime = clock ? new Date(clock) : getNow();
      const isCurrentlyActive =
        user.premiumUntil && new Date(user.premiumUntil).getTime() > currentTime.getTime();
      const baseTime = isCurrentlyActive
        ? new Date(user.premiumUntil).getTime()
        : currentTime.getTime();
      const newPremiumUntil = new Date(baseTime + planInfo.durationMs);

      user.premiumUntil = newPremiumUntil;
      await user.save({ session });

      result = {
        isPremium: true,
        premiumUntil: newPremiumUntil,
        balance: user.coinBalance,
      };
      isNewPurchase = true;
    });

    if (isNewPurchase) {
      emit(EVENTS.PREMIUM_PURCHASED, {
        userId: String(userId),
        plan,
        premiumUntil: result.premiumUntil,
      });
    }

    return result;
  } finally {
    await session.endSession();
  }
};

export default {
  isPremium,
  purchasePass,
};
