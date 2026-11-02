import { logger } from '../../utils/logger.js';
import { registerLedgerListeners } from './ledgerListeners.js';

export const registerListeners = () => {
  logger.info('Registering event bus listeners');
  registerLedgerListeners();
};

export default {
  registerListeners,
};
