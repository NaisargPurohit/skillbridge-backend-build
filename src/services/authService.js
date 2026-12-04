import crypto from 'crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import { User } from '../models/User.js';
import { ResetToken } from '../models/ResetToken.js';
import { emailService } from './emailService.js';
import config from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { emit, EVENTS } from '../utils/events.js';
import { logger } from '../utils/logger.js';
import { now } from '../utils/time.js';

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

const formatAuthUser = (user) => ({
  id: user._id.toString(),
  name: user.name,
  email: user.email,
  role: user.role,
  college: user.college,
  premiumUntil: user.premiumUntil,
  isPremium: user.isPremium(),
  coinBalance: user.coinBalance ?? 0,
});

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

  if (!user || !user.passwordHash) {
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

/**
 * Initiates forgot password flow.
 * Always returns 202 with identical generic message regardless of email existence.
 * Executes comparable cryptographic work on nonexistent emails to eliminate timing leaks.
 *
 * @param {Object} input
 * @param {string} input.email
 * @returns {Promise<{ message: string }>}
 */
export const forgotPassword = async ({ email }) => {
  const normalizedEmail = (email || '').toLowerCase().trim();

  // Generate 32-byte cryptographically secure random token and its SHA-256 hash
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

  const user = await User.findOne({ email: normalizedEmail });

  if (user) {
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes validity

    await ResetToken.create({
      userId: user._id,
      tokenHash,
      expiresAt,
    });

    const resetUrl = `${config.CLIENT_ORIGIN}/reset-password?token=${rawToken}`;

    // Dispatches password reset email (essential: never skipped)
    await emailService.send({
      to: user.email,
      template: 'password_reset',
      data: { resetUrl },
      user,
      isEssential: true,
    });
  } else {
    // Perform comparable cryptographic work to avoid timing discrepancy
    crypto.createHash('sha256').update(tokenHash).digest('hex');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  return {
    message: 'If an account with that email exists, password reset instructions have been sent.',
  };
};

/**
 * Resets user password using a valid, unexpired, single-use token.
 *
 * @param {Object} input
 * @param {string} input.token
 * @param {string} input.password
 * @returns {Promise<{ message: string }>}
 */
export const resetPassword = async ({ token, password }) => {
  if (!token || typeof token !== 'string') {
    throw new AppError(400, 'INVALID_OR_EXPIRED_TOKEN', 'Reset token is invalid or has expired');
  }

  const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');
  const currentTime = now();

  // Find unused unexpired token
  const resetToken = await ResetToken.findOne({
    tokenHash,
    usedAt: null,
    expiresAt: { $gt: currentTime },
  });

  if (!resetToken) {
    throw new AppError(400, 'INVALID_OR_EXPIRED_TOKEN', 'Reset token is invalid or has expired');
  }

  const user = await User.findById(resetToken.userId);
  if (!user) {
    throw new AppError(400, 'INVALID_OR_EXPIRED_TOKEN', 'User no longer exists');
  }

  // Hash new password with bcrypt cost 12
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  // Update password and increment tokenVersion so all existing JWT sessions are revoked
  user.passwordHash = passwordHash;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();

  // Mark token used (single use)
  resetToken.usedAt = currentTime;
  await resetToken.save();

  // Delete user's other reset tokens
  await ResetToken.deleteMany({
    userId: user._id,
    _id: { $ne: resetToken._id },
  });

  return {
    message: 'Password has been successfully reset. Please log in with your new password.',
  };
};

/**
 * Authenticates or registers a user via a Google ID token.
 * Rejects moderator accounts (existing or requested) and never logs raw credentials/tokens.
 *
 * @param {Object} input
 * @param {string} input.credential - Google ID token
 * @param {string} [input.role] - 'student' or 'requester' (required for new users)
 * @param {string} [input.college] - College/organisation name (required for new users)
 * @returns {Promise<{ user: Object, token: string, isNewUser: boolean }>}
 */
export const googleAuth = async ({ credential, role, college }) => {
  const clientId = (process.env.GOOGLE_CLIENT_ID ?? config.GOOGLE_CLIENT_ID ?? '').trim();
  if (!clientId) {
    throw new AppError(501, 'GOOGLE_AUTH_DISABLED', 'Google sign-in is not configured');
  }

  let payload;
  try {
    const client = new OAuth2Client(clientId);
    const ticket = await client.verifyIdToken({
      idToken: credential,
      audience: clientId,
    });
    payload = ticket?.getPayload();
  } catch {
    throw new AppError(401, 'INVALID_GOOGLE_TOKEN', 'Invalid or expired Google token');
  }

  if (!payload || !payload.sub || !payload.email || payload.email_verified !== true) {
    throw new AppError(401, 'INVALID_GOOGLE_TOKEN', 'Invalid or unverified Google account');
  }

  if (role !== undefined && role !== 'student' && role !== 'requester') {
    throw new AppError(422, 'VALIDATION_ERROR', 'Role must be either student or requester');
  }

  const googleId = payload.sub;
  const normalizedEmail = payload.email.toLowerCase().trim();
  let user = await User.findOne({ googleId });
  let isNewUser = false;
  let isLinked = false;

  if (!user) {
    user = await User.findOne({ email: normalizedEmail });
  }

  if (user) {
    if (user.role === 'moderator') {
      throw new AppError(403, 'FORBIDDEN_ROLE', 'Moderator accounts cannot sign in with Google');
    }

    if (user.suspended) {
      throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Your account has been suspended');
    }

    if (user.googleId && user.googleId !== googleId) {
      throw new AppError(401, 'INVALID_GOOGLE_TOKEN', 'Account is linked to a different Google ID');
    }

    if (!user.googleId) {
      user.googleId = googleId;
      await user.save();
      isLinked = true;
    }
  } else {
    const trimmedCollege = typeof college === 'string' ? college.trim() : '';
    const rawName = (payload.name || '').trim();
    const emailPrefix = normalizedEmail.split('@')[0] || 'User';
    const safeName = (rawName.length >= 2 ? rawName : emailPrefix.padEnd(2, '_')).slice(0, 100);

    if (!role || !trimmedCollege) {
      throw new AppError(
        409,
        'NEEDS_PROFILE',
        'Role and college are required to complete Google signup',
        { email: normalizedEmail, name: safeName }
      );
    }

    user = await User.create({
      name: safeName,
      email: normalizedEmail,
      googleId,
      role,
      college: trimmedCollege,
      tokenVersion: 0,
      suspended: false,
      hidden: false,
      premiumUntil: null,
    });
    isNewUser = true;

    emit(EVENTS.USER_REGISTERED, {
      userId: user._id.toString(),
      role: user.role,
    });
  }

  logger.info(
    {
      userId: user._id.toString(),
      action: isNewUser ? 'google_register' : isLinked ? 'google_link' : 'google_login',
    },
    'Google authentication succeeded'
  );

  const token = signToken(user);

  return {
    user: formatAuthUser(user),
    token,
    isNewUser,
  };
};

export default {
  register,
  login,
  googleAuth,
  getMe,
  signToken,
  forgotPassword,
  resetPassword,
};
