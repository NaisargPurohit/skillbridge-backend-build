import { logger } from '../../utils/logger.js';
import { registerLedgerListeners } from './ledgerListeners.js';
import { registerProfileListeners } from './profileListeners.js';
import { registerNotificationListeners } from './notificationListeners.js';
import { registerActivityListeners } from './activityListeners.js';
import { registerEarningListeners } from './earningListeners.js';

export const registerListeners = () => {
  logger.info('Registering event bus listeners');
  registerLedgerListeners();
  registerProfileListeners();
  registerNotificationListeners();
  registerActivityListeners();
  registerEarningListeners();
};

export default {
  registerListeners,
};
