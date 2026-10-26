import bcrypt from 'bcrypt';
import mongoose from 'mongoose';
import { User } from '../src/models/User.js';
import config from '../src/config/env.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { logger } from '../src/utils/logger.js';

const BCRYPT_ROUNDS = 12;

/**
 * Idempotently seeds a moderator user based on MODERATOR_EMAIL and MODERATOR_PASSWORD.
 */
export const seedModerator = async () => {
  const email = config.MODERATOR_EMAIL.toLowerCase().trim();
  const password = config.MODERATOR_PASSWORD;

  logger.info({ email }, 'Checking moderator account status');

  const existingModerator = await User.findOne({ email });

  if (existingModerator) {
    if (existingModerator.role !== 'moderator') {
      existingModerator.role = 'moderator';
      await existingModerator.save();
      logger.info({ email }, 'Updated existing user role to moderator');
    } else {
      logger.info({ email }, 'Moderator user already exists. No action required.');
    }
    return existingModerator;
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  const moderator = await User.create({
    name: 'Platform Moderator',
    email,
    passwordHash,
    role: 'moderator',
    college: 'SkillBridge Central',
    tokenVersion: 0,
    suspended: false,
    hidden: false,
    premiumUntil: null,
  });

  logger.info({ id: moderator._id.toString(), email }, 'Successfully seeded moderator user');
  return moderator;
};

// If run directly from CLI
if (process.argv[1] && process.argv[1].endsWith('seedModerator.js')) {
  (async () => {
    try {
      await connectDB();
      await seedModerator();
      await disconnectDB();
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'Failed to seed moderator');
      if (mongoose.connection.readyState !== 0) {
        await disconnectDB();
      }
      process.exit(1);
    }
  })();
}

export default seedModerator;
