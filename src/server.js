import path from 'node:path';
import { fileURLToPath } from 'node:url';
import config from './config/env.js';
import { runProductionSafetyChecks } from './config/productionChecks.js';
import { connectDB, disconnectDB } from './config/db.js';
import { registerListeners } from './services/listeners/index.js';
import { registerPaidStakeGuard } from './services/stakeService.js';
import { registerEarlyAccessGuard } from './services/visibility.js';
import { startJobs, stopJobs } from './jobs/index.js';
import { createApp } from './app.js';
import { checkRetentionIndexes } from './services/privacyService.js';
import { logger } from './utils/logger.js';

let isShuttingDown = false;

/**
 * Handles graceful shutdown by closing the HTTP server and disconnecting the database cleanly.
 *
 * @param {import('node:http').Server} server
 * @param {string} [signal='SIGTERM']
 */
export const gracefulShutdown = async (server, signal = 'SIGTERM') => {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  logger.info({ signal }, `Received ${signal}, initiating graceful shutdown...`);

  try {
    // 1. Close HTTP server so new connections are rejected
    if (server && typeof server.close === 'function') {
      await new Promise((resolve, reject) => {
        server.close((err) => {
          if (err) {
            return reject(err);
          }
          return resolve();
        });
      });
      logger.info('HTTP server closed');
    }

    // 2. Stop background scheduled jobs
    stopJobs();

    // 3. Disconnect database cleanly
    await disconnectDB();

    logger.info('Graceful shutdown completed cleanly');
  } catch (error) {
    logger.error({ err: error.message }, 'Error occurred during graceful shutdown');
    throw error;
  }
};

export const startServer = async () => {
  try {
    // 1. Validate production safety checks before binding or connecting
    runProductionSafetyChecks();

    // 2. Connect to MongoDB database
    await connectDB();

    // Verify TTL indexes against retention config
    checkRetentionIndexes(logger);

    // 3. Register event bus listeners and apply guards
    registerListeners();
    registerPaidStakeGuard();
    registerEarlyAccessGuard();

    // 4. Create express application
    const app = createApp();

    // 5. Start listening on configured port
    const server = app.listen(config.PORT, () => {
      logger.info(
        { port: config.PORT, env: config.NODE_ENV },
        `SkillBridge backend running on port ${config.PORT}`
      );
    });

    // 6. Start background scheduled jobs (if ENABLE_JOBS=true)
    startJobs();

    // 7. Register signal handlers for graceful shutdown (non-test environments)
    if (config.NODE_ENV !== 'test') {
      const handleSignal = async (signal) => {
        const forceExitTimeout = setTimeout(() => {
          logger.fatal('Forceful shutdown after timeout');
          process.exit(1);
        }, 10000);
        forceExitTimeout.unref();

        try {
          await gracefulShutdown(server, signal);
          process.exit(0);
        } catch {
          process.exit(1);
        }
      };

      process.once('SIGTERM', () => handleSignal('SIGTERM'));
      process.once('SIGINT', () => handleSignal('SIGINT'));
    }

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
