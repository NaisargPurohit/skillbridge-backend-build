import path from 'node:path';
import { fileURLToPath } from 'node:url';
import config from './config/env.js';
import { connectDB } from './config/db.js';
import { registerListeners } from './services/listeners/index.js';
import { createApp } from './app.js';
import { logger } from './utils/logger.js';

export const startServer = async () => {
  try {
    // 1. Connect to MongoDB database
    await connectDB();

    // 2. Register event bus listeners
    registerListeners();

    // 3. Create express application
    const app = createApp();

    // 4. Start listening on configured port
    const server = app.listen(config.PORT, () => {
      logger.info(
        { port: config.PORT, env: config.NODE_ENV },
        `SkillBridge backend running on port ${config.PORT}`
      );
    });

    return { app, server };
  } catch (error) {
    logger.fatal({ err: error.message, stack: error.stack }, 'Failed to start server');
    process.exit(1);
  }
};

// Process-level unhandled rejection/exception logging
process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, 'Unhandled Promise Rejection detected');
});

process.on('uncaughtException', (error) => {
  logger.fatal({ err: error.message, stack: error.stack }, 'Uncaught Exception detected');
  process.exit(1);
});

// Auto-start when executed directly from command line (node src/server.js)
if (process.argv[1]) {
  const currentFilePath = fileURLToPath(import.meta.url);
  if (path.resolve(process.argv[1]) === path.resolve(currentFilePath)) {
    startServer();
  }
}

export default startServer;
