import jwt from 'jsonwebtoken';
import { User } from '../models/User.js';
import config from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/**
 * Extracts JWT token from either httpOnly cookies or Authorization Bearer header.
 *
 * @param {import('express').Request} req
 * @returns {string|null}
 */
export const extractToken = (req) => {
  if (req.cookies && req.cookies.token) {
    return req.cookies.token;
  }

  const authHeader = req.headers.authorization || req.headers.Authorization;
  if (authHeader && typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.split(' ')[1].trim();
  }

  return null;
};

/**
 * Middleware: Verifies JWT, loads user, verifies tokenVersion & suspended status.
 * Attaches req.user to request.
 */
export const authenticate = asyncHandler(async (req, res, next) => {
  const token = extractToken(req);

  if (!token) {
    return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
  }

  let decoded;
  try {
    decoded = jwt.verify(token, config.JWT_SECRET);
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return next(new AppError(401, 'TOKEN_EXPIRED', 'Token has expired'));
    }
    return next(new AppError(401, 'INVALID_TOKEN', 'Invalid token'));
  }

  if (!decoded || !decoded.sub) {
    return next(new AppError(401, 'INVALID_TOKEN', 'Invalid token payload'));
  }

  const user = await User.findById(decoded.sub);

  if (!user) {
    return next(new AppError(401, 'USER_NOT_FOUND', 'User no longer exists'));
  }

  if (user.suspended) {
    return next(new AppError(403, 'ACCOUNT_SUSPENDED', 'Your account has been suspended'));
  }

  // Token version invalidation check (e.g. after password reset or logout all sessions)
  if (decoded.tokenVersion !== undefined && decoded.tokenVersion !== user.tokenVersion) {
    return next(new AppError(401, 'TOKEN_REVOKED', 'Token has been revoked'));
  }

  req.user = user;
  return next();
});

/**
 * Middleware: Optional authentication.
 * If token is provided and valid, loads req.user; otherwise leaves req.user null/undefined.
 */
export const optionalAuth = asyncHandler(async (req, res, next) => {
  const token = extractToken(req);

  if (!token) {
    req.user = null;
    return next();
  }

  try {
    const decoded = jwt.verify(token, config.JWT_SECRET);
    if (decoded && decoded.sub) {
      const user = await User.findById(decoded.sub);
      if (user && !user.suspended && decoded.tokenVersion === user.tokenVersion) {
        req.user = user;
      }
    }
  } catch {
    // Silently ignore invalid or expired tokens in optionalAuth
    req.user = null;
  }

  return next();
});

/**
 * Middleware factory: Enforces user role restriction.
 * Returns 403 FORBIDDEN if user role is not in allowed roles list.
 *
 * @param {...string} allowedRoles
 * @returns {import('express').RequestHandler}
 */
export const requireRole = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(403, 'FORBIDDEN', `Access forbidden: requires one of [${allowedRoles.join(', ')}]`)
      );
    }

    return next();
  };
};

export default {
  authenticate,
  optionalAuth,
  requireRole,
  extractToken,
};
