import { on, EVENTS } from '../../utils/events.js';
import { logger } from '../../utils/logger.js';
import { ECONOMY } from '../../config/economy.js';
import * as ledgerService from '../ledgerService.js';

let isRegistered = false;

/**
 * Registers listeners for ledger-related domain events.
 */
export const registerLedgerListeners = () => {
  if (isRegistered) {
    return;
  }
  isRegistered = true;

  on(EVENTS.USER_REGISTERED, async (payload) => {
    try {
      const userId = payload?.userId || payload?.user?._id || payload?.user?.id || payload?.id;
      const role = payload?.role || payload?.user?.role;

      if (role === 'student' && userId) {
        logger.info({ userId }, 'Crediting student signup bonus');
        await ledgerService.earn(
          userId,
          ECONOMY.SIGNUP_BONUS,
          'signup_bonus',
          String(userId),
          { note: 'Student registration bonus' },
          { capped: false }
        );
      }
    } catch (err) {
      logger.error({ err, payload }, 'Failed to award signup bonus to student');
    }
  });
};

/**
 * Resets listener registration flag (useful for test isolation).
 */
export const resetLedgerListeners = () => {
  isRegistered = false;
};

export default registerLedgerListeners;
