import mongoose from 'mongoose';
import config from './env.js';
import { logger } from '../utils/logger.js';

let isListeningToSignals = false;

// Attach event listeners once
mongoose.connection.on('connected', () => {
  logger.info({ uri: config.MONGO_URI.replace(/:([^:@]{1,})@/, ':****@') }, 'MongoDB connected');
});

mongoose.connection.on('error', (err) => {
  logger.error({ err }, 'MongoDB connection error');
});

mongoose.connection.on('disconnected', () => {
  logger.warn('MongoDB disconnected');
});

mongoose.connection.on('reconnected', () => {
  logger.info('MongoDB reconnected');
});

export const getDBState = () => {
  const states = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  return states[mongoose.connection.readyState] || 'unknown';
};

export const connectDB = async (uri = config.MONGO_URI, maxRetries = 5, initialDelayMs = 1000) => {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  let attempt = 0;
  while (attempt < maxRetries) {
    try {
      attempt += 1;
      await mongoose.connect(uri);
      registerSignalHandlers();
      return mongoose.connection;
    } catch (err) {
      logger.error({ attempt, maxRetries, err: err.message }, 'Failed to connect to MongoDB');

      if (attempt >= maxRetries) {
        throw new Error(
          `Unable to connect to MongoDB after ${maxRetries} attempts: ${err.message}`
        );
      }

      const backoffMs = initialDelayMs * Math.pow(2, attempt - 1);
      logger.info(`Retrying MongoDB connection in ${backoffMs}ms...`);
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }
  }
};

export const disconnectDB = async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close();
    logger.info('MongoDB connection closed cleanly');
  }
};

const registerSignalHandlers = () => {
  if (isListeningToSignals || config.NODE_ENV === 'test') {
    return;
  }

  const handleShutdown = async (signal) => {
    logger.info({ signal }, 'Closing database connection on termination signal');
    try {
      await disconnectDB();
      process.exit(0);
    } catch (error) {
      logger.error({ error }, 'Error closing database connection on shutdown');
      process.exit(1);
    }
  };

  process.once('SIGINT', () => handleShutdown('SIGINT'));
  process.once('SIGTERM', () => handleShutdown('SIGTERM'));
  isListeningToSignals = true;
};

export default { connectDB, disconnectDB, getDBState };
