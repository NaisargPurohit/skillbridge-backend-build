import { logger } from '../../utils/logger.js';

export const registerListeners = () => {
  logger.info('Registering event bus listeners');
  // Later features will register their domain listeners here without modifying app.js or server.js
};

export default {
  registerListeners,
};
