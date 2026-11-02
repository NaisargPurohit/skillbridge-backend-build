import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { User } from '../models/User.js';
import config from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { emit, EVENTS } from '../utils/events.js';

// Pre-computed dummy hash using bcrypt cost 12 so failed logins against unknown emails take identical processing time
const DUMMY_HASH = '$2b$12$e80yq9g2hP5k5MhH7/W6/ek0K3Zg6y7qG47gqXG.75P3KkO3qCg5K';
const BCRYPT_ROUNDS = 12;

/**
 * Creates a signed JWT containing sub, role, and tokenVersion.
 * Note: Never store premium status in the JWT payload.
 *
 * @param {Object} user
 * @returns {string} Signed JWT
 */
export const signToken = (user) => {
  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
      tokenVersion: user.tokenVersion ?? 0,
    },
    config.JWT_SECRET,
    {
      expiresIn: config.JWT_EXPIRES_IN,
    }
  );
};

/**
 * Registers a new user. Only 'student' and 'requester' roles are allowed from the public.
 *
 * @param {Object} input
 * @param {string} input.name
 * @param {string} input.email
 * @param {string} input.password
 * @param {string} input.role
 * @param {string} [input.college]
 * @returns {Promise<{ user: Object, token: string }>}
 */
export const register = async ({ name, email, password, role, college = '' }) => {
  const normalizedEmail = email.toLowerCase().trim();

  // Guard against public moderator registration
  if (role !== 'student' && role !== 'requester') {
    throw new AppError(400, 'INVALID_ROLE', 'Only student and requester roles can be registered');
  }

  // Check for duplicate email
  const existingUser = await User.findOne({ email: normalizedEmail });
  if (existingUser) {
    throw new AppError(409, 'DUPLICATE', 'An account with that email already exists');
  }

  // Hash password with bcrypt cost 12
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  const user = await User.create({
    name: name.trim(),
    email: normalizedEmail,
    passwordHash,
    role,
    college: college.trim(),
    tokenVersion: 0,
    suspended: false,
    hidden: false,
    premiumUntil: null,
  });

  const token = signToken(user);

  // Emit domain event user.registered with { userId, role }
  emit(EVENTS.USER_REGISTERED, {
    userId: user._id.toString(),
    role: user.role,
  });

  const isPremium = user.isPremium();

  return {
    user: {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
      college: user.college,
      premiumUntil: user.premiumUntil,
      isPremium,
      coinBalance: user.coinBalance ?? 0,
    },
    token,
  };
};

/**
 * Authenticates user credentials.
 * Returns identical generic error for unknown email vs wrong password,
 * and performs bcrypt compare against dummy hash for non-existent users.
 *
 * @param {Object} input
 * @param {string} input.email
 * @param {string} input.password
 * @returns {Promise<{ user: Object, token: string }>}
 */
export const login = async ({ email, password }) => {
  const normalizedEmail = email.toLowerCase().trim();

  // Fetch user including hidden passwordHash
  const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');

  if (!user) {
    // Perform dummy hash comparison to prevent timing-based user enumeration attacks
    await bcrypt.compare(password, DUMMY_HASH);
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const isMatch = await bcrypt.compare(password, user.passwordHash);
  if (!isMatch) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  if (user.suspended) {
    throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Your account has been suspended');
  }

  const token = signToken(user);
  const isPremium = user.isPremium();

  return {
    user: {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
      college: user.college,
      premiumUntil: user.premiumUntil,
      isPremium,
      coinBalance: user.coinBalance ?? 0,
    },
    token,
  };
};

/**
 * Retrieves the currently authenticated user's profile and computes fresh isPremium from database.
 *
 * @param {string} userId
 * @returns {Promise<Object>}
 */
export const getMe = async (userId) => {
  const user = await User.findById(userId);

  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  }

  if (user.suspended) {
    throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Your account has been suspended');
  }

  const isPremium = user.isPremium();

  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    college: user.college,
    premiumUntil: user.premiumUntil,
    isPremium,
    coinBalance: user.coinBalance ?? 0,
  };
};

export default {
  register,
  login,
  getMe,
  signToken,
};
