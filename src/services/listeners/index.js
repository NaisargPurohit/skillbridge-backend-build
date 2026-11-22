import { logger } from '../../utils/logger.js';
import { registerLedgerListeners } from './ledgerListeners.js';
import { registerProfileListeners } from './profileListeners.js';
import { registerNotificationListeners } from './notificationListeners.js';
import { registerActivityListeners } from './activityListeners.js';
import { registerEarningListeners } from './earningListeners.js';
import { registerEmailListeners } from './emailListeners.js';
import { registerStakeListeners } from './stakeListeners.js';
import { registerProfileViewListeners } from './profileViewListeners.js';
import { registerAnalyticsListeners } from './analyticsListeners.js';
import { registerSavedSearchListeners } from './savedSearchListeners.js';

export const registerListeners = () => {
  logger.info('Registering event bus listeners');
  registerLedgerListeners();
  registerProfileListeners();
  registerNotificationListeners();
  registerActivityListeners();
  registerEarningListeners();
  registerEmailListeners();
  registerStakeListeners();
  registerProfileViewListeners();
  registerAnalyticsListeners();
  registerSavedSearchListeners();
};

export default {
  registerListeners,
};
