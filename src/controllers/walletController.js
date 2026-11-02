import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import * as ledgerService from '../services/ledgerService.js';

/**
 * Retrieves authenticated user's coin balance and the 10 most recent ledger entries.
 * GET /api/wallet
 */
export const getWallet = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const balance = await ledgerService.getBalance(userId);
  const history = await ledgerService.getHistory(userId, { page: 1, limit: 10 });

  return ok(res, {
    balance,
    entries: history.items,
  });
});

/**
 * Retrieves paginated coin ledger history for authenticated user.
 * GET /api/wallet/history?page&limit
 */
export const getWalletHistory = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const history = await ledgerService.getHistory(userId, {
    page: req.query.page,
    limit: req.query.limit,
  });

  return ok(res, history);
});

export default {
  getWallet,
  getWalletHistory,
};
