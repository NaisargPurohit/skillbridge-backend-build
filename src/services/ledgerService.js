import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { CoinLedger } from '../models/CoinLedger.js';
import { ECONOMY } from '../config/economy.js';
import { AppError } from '../utils/errors.js';
import { emit, EVENTS } from '../utils/events.js';
import { now, istDayBoundaries } from '../utils/time.js';
import { paginate, pageResult } from '../utils/paginate.js';

/**
 * Earns coins for a user with optional IST daily cap enforcement.
 * Entire mutation is executed inside a Mongoose transaction.
 *
 * @param {string|mongoose.Types.ObjectId} userId
 * @param {number} amount
 * @param {string} reason
 * @param {string} refId
 * @param {Object} [meta={}]
 * @param {Object} [options={ capped: true }]
 * @returns {Promise<Object>} Created or existing ledger document
 */
export const earn = async (userId, amount, reason, refId, meta = {}, options = {}) => {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new AppError(400, 'INVALID_AMOUNT', 'Earn amount must be a positive integer');
  }
  if (!reason || typeof reason !== 'string') {
    throw new AppError(400, 'INVALID_REASON', 'Reason is required and must be a string');
  }
  if (!refId || typeof refId !== 'string') {
    throw new AppError(400, 'INVALID_REF_ID', 'RefId is required and must be a string');
  }

  // Pre-check for strict idempotency
  const existing = await CoinLedger.findOne({ userId, reason, refId });
  if (existing) {
    const res = existing.toObject ? existing.toObject() : { ...existing };
    res.creditedAmount = existing.meta?.creditedAmount ?? existing.delta;
    res.skippedAmount = existing.meta?.skippedAmount ?? 0;
    res.capped = existing.meta?.capped ?? false;
    return res;
  }

  const capped = options.capped !== undefined ? Boolean(options.capped) : true;
  const session = await mongoose.startSession();

  try {
    let entry;
    let isNew = false;
    let delta = 0;
    let creditedAmount = amount;
    let skippedAmount = 0;

    await session.withTransaction(async () => {
      // Re-check idempotency inside transaction
      const existingInTx = await CoinLedger.findOne({ userId, reason, refId }).session(session);
      if (existingInTx) {
        entry = existingInTx;
        return;
      }

      if (capped) {
        const { start: istStart, end: istEnd } = istDayBoundaries(now());
        const todayCappedEntries = await CoinLedger.find({
          userId,
          type: 'earn',
          'meta.capped': true,
          createdAt: { $gte: istStart, $lte: istEnd },
        }).session(session);

        const alreadyEarned = todayCappedEntries.reduce((sum, item) => sum + (item.delta || 0), 0);
        const remainingCap = Math.max(0, ECONOMY.DAILY_EARNING_CAP - alreadyEarned);

        creditedAmount = Math.min(amount, remainingCap);
        skippedAmount = amount - creditedAmount;
        delta = creditedAmount;
      } else {
        creditedAmount = amount;
        skippedAmount = 0;
        delta = amount;
      }

      const updatedUser = await User.findOneAndUpdate(
        { _id: userId },
        { $inc: { coinBalance: delta } },
        { new: true, session }
      );

      if (!updatedUser) {
        throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
      }

      const balanceAfter = updatedUser.coinBalance;
      const ledgerMeta = {
        ...meta,
        capped,
        requestedAmount: amount,
        creditedAmount,
        skippedAmount,
      };

      const [created] = await CoinLedger.create(
        [
          {
            userId,
            delta,
            type: 'earn',
            reason,
            refId,
            balanceAfter,
            meta: ledgerMeta,
            createdAt: now(),
          },
        ],
        { session }
      );

      entry = created;
      isNew = true;
    });

    if (isNew) {
      emit(EVENTS.COIN_CHANGED, { userId: String(userId), delta, reason });
    }

    const res = entry.toObject ? entry.toObject() : { ...entry };
    res.creditedAmount = creditedAmount;
    res.skippedAmount = skippedAmount;
    res.capped = capped;
    return res;
  } catch (err) {
    if (err.code === 11000 || err.message?.includes('E11000')) {
      const duplicateRecord = await CoinLedger.findOne({ userId, reason, refId });
      if (duplicateRecord) {
        const res = duplicateRecord.toObject ? duplicateRecord.toObject() : { ...duplicateRecord };
        res.creditedAmount = duplicateRecord.meta?.creditedAmount ?? duplicateRecord.delta;
        res.skippedAmount = duplicateRecord.meta?.skippedAmount ?? 0;
        res.capped = duplicateRecord.meta?.capped ?? false;
        return res;
      }
    }
    throw err;
  } finally {
    await session.endSession();
  }
};

/**
 * Spends coins from user's balance.
 * Uses conditional update so parallel spends cannot overdraw.
 * Fails with 409 INSUFFICIENT_COINS if balance is too low.
 *
 * @param {string|mongoose.Types.ObjectId} userId
 * @param {number} amount
 * @param {string} reason
 * @param {string} refId
 * @param {Object} [meta={}]
 * @returns {Promise<Object>} Created or existing ledger document
 */
export const spend = async (userId, amount, reason, refId, meta = {}, options = {}) => {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new AppError(400, 'INVALID_AMOUNT', 'Spend amount must be a positive integer');
  }
  if (!reason || typeof reason !== 'string') {
    throw new AppError(400, 'INVALID_REASON', 'Reason is required and must be a string');
  }
  if (!refId || typeof refId !== 'string') {
    throw new AppError(400, 'INVALID_REF_ID', 'RefId is required and must be a string');
  }

  // Pre-check for strict idempotency
  const existing = await CoinLedger.findOne({ userId, reason, refId });
  if (existing) {
    return existing;
  }

  const executeSpend = async (activeSession) => {
    // Re-check idempotency inside transaction
    const existingInTx = await CoinLedger.findOne({ userId, reason, refId }).session(activeSession);
    if (existingInTx) {
      return { entry: existingInTx, isNew: false };
    }

    // Conditional atomic deduction: only update if coinBalance >= amount
    const updatedUser = await User.findOneAndUpdate(
      { _id: userId, coinBalance: { $gte: amount } },
      { $inc: { coinBalance: -amount } },
      { new: true, session: activeSession }
    );

    if (!updatedUser) {
      const userExists = await User.exists({ _id: userId }).session(activeSession);
      if (!userExists) {
        throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
      }
      throw new AppError(409, 'INSUFFICIENT_COINS', 'Insufficient coin balance');
    }

    const balanceAfter = updatedUser.coinBalance;
    const [created] = await CoinLedger.create(
      [
        {
          userId,
          delta: -amount,
          type: 'spend',
          reason,
          refId,
          balanceAfter,
          meta,
          createdAt: now(),
        },
      ],
      { session: activeSession }
    );

    return { entry: created, isNew: true };
  };

  if (options.session) {
    const { entry, isNew } = await executeSpend(options.session);
    if (isNew) {
      emit(EVENTS.COIN_CHANGED, { userId: String(userId), delta: -amount, reason });
    }
    return entry;
  }

  const session = await mongoose.startSession();

  try {
    let entry;
    let isNew = false;

    await session.withTransaction(async () => {
      const result = await executeSpend(session);
      entry = result.entry;
      isNew = result.isNew;
    });

    if (isNew) {
      emit(EVENTS.COIN_CHANGED, { userId: String(userId), delta: -amount, reason });
    }

    return entry;
  } catch (err) {
    if (err.code === 11000 || err.message?.includes('E11000')) {
      const duplicateRecord = await CoinLedger.findOne({ userId, reason, refId });
      if (duplicateRecord) return duplicateRecord;
    }
    throw err;
  } finally {
    await session.endSession();
  }
};

/**
 * Places a hold on user's coins as a negative-delta entry.
 * Fails with 409 INSUFFICIENT_COINS if balance is too low.
 *
 * @param {string|mongoose.Types.ObjectId} userId
 * @param {number} amount
 * @param {string} reason
 * @param {string} refId
 * @param {Object} [meta={}]
 * @param {Object} [options={}]
 * @returns {Promise<Object>} Created or existing ledger document
 */
export const hold = async (userId, amount, reason, refId, meta = {}, options = {}) => {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new AppError(400, 'INVALID_AMOUNT', 'Hold amount must be a positive integer');
  }
  if (!reason || typeof reason !== 'string') {
    throw new AppError(400, 'INVALID_REASON', 'Reason is required and must be a string');
  }
  if (!refId || typeof refId !== 'string') {
    throw new AppError(400, 'INVALID_REF_ID', 'RefId is required and must be a string');
  }

  // Pre-check for strict idempotency
  const existing = await CoinLedger.findOne({ userId, reason, refId });
  if (existing) {
    return existing;
  }

  const executeHold = async (activeSession) => {
    // Re-check idempotency inside transaction
    const existingInTx = await CoinLedger.findOne({ userId, reason, refId }).session(activeSession);
    if (existingInTx) {
      return { entry: existingInTx, isNew: false };
    }

    // Conditional atomic deduction: only update if coinBalance >= amount
    const updatedUser = await User.findOneAndUpdate(
      { _id: userId, coinBalance: { $gte: amount } },
      { $inc: { coinBalance: -amount } },
      { new: true, session: activeSession }
    );

    if (!updatedUser) {
      const userExists = await User.exists({ _id: userId }).session(activeSession);
      if (!userExists) {
        throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
      }
      throw new AppError(409, 'INSUFFICIENT_COINS', 'Insufficient coin balance');
    }

    const balanceAfter = updatedUser.coinBalance;
    const [created] = await CoinLedger.create(
      [
        {
          userId,
          delta: -amount,
          type: 'hold',
          reason,
          refId,
          balanceAfter,
          meta,
          createdAt: now(),
        },
      ],
      { session: activeSession }
    );

    return { entry: created, isNew: true };
  };

  if (options.session) {
    const { entry, isNew } = await executeHold(options.session);
    if (isNew) {
      emit(EVENTS.COIN_CHANGED, { userId: String(userId), delta: -amount, reason });
    }
    return entry;
  }

  const session = await mongoose.startSession();

  try {
    let entry;
    let isNew = false;

    await session.withTransaction(async () => {
      const result = await executeHold(session);
      entry = result.entry;
      isNew = result.isNew;
    });

    if (isNew) {
      emit(EVENTS.COIN_CHANGED, { userId: String(userId), delta: -amount, reason });
    }

    return entry;
  } catch (err) {
    if (err.code === 11000 || err.message?.includes('E11000')) {
      const duplicateRecord = await CoinLedger.findOne({ userId, reason, refId });
      if (duplicateRecord) return duplicateRecord;
    }
    throw err;
  } finally {
    await session.endSession();
  }
};

/**
 * Reverses a hold exactly once by crediting back the held amount.
 *
 * @param {string|mongoose.Types.ObjectId} userId
 * @param {string} holdRefId
 * @param {string} [customReason='hold_release']
 * @param {Object} [meta={}]
 * @returns {Promise<Object>} Created or existing release ledger document
 */
export const release = async (userId, holdRefId, customReason = null, meta = {}) => {
  if (!holdRefId || typeof holdRefId !== 'string') {
    throw new AppError(400, 'INVALID_REF_ID', 'holdRefId is required and must be a string');
  }
  const reason = customReason || 'hold_release';

  // Check if this release was already recorded (idempotency)
  const existing = await CoinLedger.findOne({ userId, reason, refId: holdRefId });
  if (existing) {
    return existing;
  }

  const session = await mongoose.startSession();

  try {
    let entry;
    let isNew = false;
    let delta = 0;

    await session.withTransaction(async () => {
      // Find original hold
      const originalHold = await CoinLedger.findOne({ userId, type: 'hold', refId: holdRefId }).session(session);
      if (!originalHold) {
        throw new AppError(404, 'HOLD_NOT_FOUND', `No hold found with refId: ${holdRefId}`);
      }

      // Check if already released
      const existingRelease = await CoinLedger.findOne({ userId, type: 'release', refId: holdRefId }).session(session);
      if (existingRelease) {
        entry = existingRelease;
        return;
      }

      // Check if already forfeited
      const existingForfeit = await CoinLedger.findOne({ userId, type: 'forfeit', refId: holdRefId }).session(session);
      if (existingForfeit) {
        throw new AppError(409, 'HOLD_ALREADY_SETTLED', 'Hold has already been forfeited');
      }

      delta = Math.abs(originalHold.delta);

      const updatedUser = await User.findByIdAndUpdate(
        userId,
        { $inc: { coinBalance: delta } },
        { new: true, session }
      );

      if (!updatedUser) {
        throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
      }

      const balanceAfter = updatedUser.coinBalance;
      const [created] = await CoinLedger.create(
        [
          {
            userId,
            delta,
            type: 'release',
            reason,
            refId: holdRefId,
            balanceAfter,
            meta: {
              holdId: originalHold._id,
              originalReason: originalHold.reason,
              ...meta,
            },
            createdAt: now(),
          },
        ],
        { session }
      );

      entry = created;
      isNew = true;
    });

    if (isNew) {
      emit(EVENTS.COIN_CHANGED, { userId: String(userId), delta, reason });
    }

    return entry;
  } catch (err) {
    if (err.code === 11000 || err.message?.includes('E11000')) {
      const duplicateRecord = await CoinLedger.findOne({ userId, reason, refId: holdRefId });
      if (duplicateRecord) return duplicateRecord;
    }
    throw err;
  } finally {
    await session.endSession();
  }
};

/**
 * Forfeits a hold, marking it as lost with delta 0. Coins are not returned.
 *
 * @param {string|mongoose.Types.ObjectId} userId
 * @param {string} holdRefId
 * @param {string} [customReason='hold_forfeit']
 * @param {Object} [meta={}]
 * @returns {Promise<Object>} Created or existing forfeit ledger document
 */
export const forfeit = async (userId, holdRefId, customReason = null, meta = {}) => {
  if (!holdRefId || typeof holdRefId !== 'string') {
    throw new AppError(400, 'INVALID_REF_ID', 'holdRefId is required and must be a string');
  }
  const reason = customReason || 'hold_forfeit';

  // Check if this forfeit was already recorded (idempotency)
  const existing = await CoinLedger.findOne({ userId, reason, refId: holdRefId });
  if (existing) {
    return existing;
  }

  const session = await mongoose.startSession();

  try {
    let entry;
    let isNew = false;

    await session.withTransaction(async () => {
      // Find original hold
      const originalHold = await CoinLedger.findOne({ userId, type: 'hold', refId: holdRefId }).session(session);
      if (!originalHold) {
        throw new AppError(404, 'HOLD_NOT_FOUND', `No hold found with refId: ${holdRefId}`);
      }

      // Check if already forfeited
      const existingForfeit = await CoinLedger.findOne({ userId, type: 'forfeit', refId: holdRefId }).session(session);
      if (existingForfeit) {
        entry = existingForfeit;
        return;
      }

      // Check if already released
      const existingRelease = await CoinLedger.findOne({ userId, type: 'release', refId: holdRefId }).session(session);
      if (existingRelease) {
        throw new AppError(409, 'HOLD_ALREADY_SETTLED', 'Hold has already been released');
      }

      const user = await User.findById(userId).session(session);
      if (!user) {
        throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
      }

      const balanceAfter = user.coinBalance;
      const [created] = await CoinLedger.create(
        [
          {
            userId,
            delta: 0,
            type: 'forfeit',
            reason,
            refId: holdRefId,
            balanceAfter,
            meta: {
              holdId: originalHold._id,
              originalReason: originalHold.reason,
              lostAmount: Math.abs(originalHold.delta),
              ...meta,
            },
            createdAt: now(),
          },
        ],
        { session }
      );

      entry = created;
      isNew = true;
    });

    if (isNew) {
      emit(EVENTS.COIN_CHANGED, { userId: String(userId), delta: 0, reason });
    }

    return entry;
  } catch (err) {
    if (err.code === 11000 || err.message?.includes('E11000')) {
      const duplicateRecord = await CoinLedger.findOne({ userId, reason, refId: holdRefId });
      if (duplicateRecord) return duplicateRecord;
    }
    throw err;
  } finally {
    await session.endSession();
  }
};

/**
 * Gets cached coin balance for a user.
 *
 * @param {string|mongoose.Types.ObjectId} userId
 * @returns {Promise<number>} Current coin balance
 */
export const getBalance = async (userId) => {
  const user = await User.findById(userId).select('coinBalance').lean();
  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  }
  return user.coinBalance ?? 0;
};

/**
 * Retrieves paginated coin ledger history for a user, newest first.
 *
 * @param {string|mongoose.Types.ObjectId} userId
 * @param {number|Object} [pageOrOptions=1]
 * @param {number} [maybeLimit=20]
 * @returns {Promise<Object>} Paginated result envelope { items, page, limit, total }
 */
export const getHistory = async (userId, pageOrOptions = 1, maybeLimit = 20) => {
  let page = 1;
  let limit = 20;

  if (typeof pageOrOptions === 'object' && pageOrOptions !== null) {
    page = pageOrOptions.page ?? 1;
    limit = pageOrOptions.limit ?? 20;
  } else {
    page = pageOrOptions ?? 1;
    limit = maybeLimit ?? 20;
  }

  const { page: p, limit: l, skip } = paginate({ page, limit });

  const query = { userId };
  const [items, total] = await Promise.all([
    CoinLedger.find(query).sort({ createdAt: -1 }).skip(skip).limit(l).lean(),
    CoinLedger.countDocuments(query),
  ]);

  const formattedItems = items.map((doc) => ({
    ...doc,
    id: doc._id.toString(),
  }));

  return pageResult(formattedItems, total, p, l);
};

/**
 * Recomputes the balance from all ledger rows and reports any mismatch.
 *
 * @param {string|mongoose.Types.ObjectId} userId
 * @param {Object} [options={ autoFix: false }]
 * @returns {Promise<Object>} Reconciliation report
 */
export const reconcile = async (userId, { autoFix = false } = {}) => {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  }

  const agg = await CoinLedger.aggregate([
    { $match: { userId: user._id } },
    { $group: { _id: null, total: { $sum: '$delta' } } },
  ]);

  const ledgerBalance = agg.length > 0 ? agg[0].total : 0;
  const cachedBalance = user.coinBalance ?? 0;
  const matched = cachedBalance === ledgerBalance;
  const mismatch = !matched;
  const difference = cachedBalance - ledgerBalance;

  let fixed = false;
  if (autoFix && mismatch) {
    await User.updateOne({ _id: user._id }, { $set: { coinBalance: ledgerBalance } });
    fixed = true;
  }

  return {
    userId: user._id.toString(),
    cachedBalance,
    ledgerBalance,
    matched,
    mismatch,
    difference,
    fixed,
  };
};

export default {
  earn,
  spend,
  hold,
  release,
  forfeit,
  getBalance,
  getHistory,
  reconcile,
};
