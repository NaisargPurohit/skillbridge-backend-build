import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import config from '../config/env.js';

/**
 * Standard rate limit exceeded handler returning the uniform API error envelope.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 * @param {Object} options
 */
export const rateLimitHandler = (req, res, next, options) => {
  return res.status(options.statusCode || 429).json({
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: options.message || 'Too many requests, please try again later.',
    },
  });
};

/**
 * Global rate limiter: applied to all `/api` routes.
 * Defaults to 300 requests per 15 minutes per IP.
 * Configurable via RATE_LIMIT_GLOBAL_MAX and RATE_LIMIT_GLOBAL_WINDOW_MS.
 *
 * @param {Object} [overrides={}]
 * @returns {import('express').RequestHandler}
 */
export const createGlobalLimiter = (overrides = {}) => {
  return rateLimit({
    windowMs: overrides.windowMs ?? config.RATE_LIMIT_GLOBAL_WINDOW_MS,
    limit: overrides.limit ?? config.RATE_LIMIT_GLOBAL_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    handler: rateLimitHandler,
    message: 'Too many requests to the API, please try again later.',
    ...overrides,
  });
};

export const globalLimiter = createGlobalLimiter();

/**
 * Auth rate limiter factory: for authentication routes (login, register, reset password).
 * Defaults to 10 requests per 15 minutes per IP.
 * Configurable via RATE_LIMIT_AUTH_MAX and RATE_LIMIT_AUTH_WINDOW_MS.
 *
 * @param {Object} [options={}]
 * @returns {import('express').RequestHandler}
 */
export const authLimiter = (options = {}) => {
  return rateLimit({
    windowMs: options.windowMs ?? config.RATE_LIMIT_AUTH_WINDOW_MS,
    limit: options.limit ?? config.RATE_LIMIT_AUTH_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    handler: rateLimitHandler,
    message: 'Too many authentication attempts, please try again later.',
    ...options,
  });
};

/**
 * AI rate limiter factory: for LLM / AI generation routes.
 * Keyed by authenticated user ID (req.user?.id or req.user?._id) with IP fallback.
 * Defaults to 20 requests per hour.
 * Configurable via RATE_LIMIT_AI_MAX and RATE_LIMIT_AI_WINDOW_MS.
 *
 * @param {Object} [options={}]
 * @returns {import('express').RequestHandler}
 */
export const aiLimiter = (options = {}) => {
  return rateLimit({
    windowMs: options.windowMs ?? config.RATE_LIMIT_AI_WINDOW_MS,
    limit: options.limit ?? config.RATE_LIMIT_AI_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
      if (req.user && (req.user.id || req.user._id)) {
        return `user_${req.user.id || req.user._id}`;
      }
      return ipKeyGenerator(req);
    },
    handler: rateLimitHandler,
    message: 'AI request limit reached, please try again later.',
    ...options,
  });
};

/**
 * Report rate limiter factory: for user report creation.
 * Keyed by authenticated user ID (req.user?.id or req.user?._id) with IP fallback.
 * Defaults to 20 requests per 15 minutes.
 *
 * @param {Object} [options={}]
 * @returns {import('express').RequestHandler}
 */
export const reportLimiter = (options = {}) => {
  return rateLimit({
    windowMs: options.windowMs ?? 15 * 60 * 1000,
    limit: options.limit ?? 20,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
      if (req.user && (req.user.id || req.user._id)) {
        return `report_user_${req.user.id || req.user._id}`;
      }
      return ipKeyGenerator(req);
    },
    handler: rateLimitHandler,
    message: 'Too many reports submitted, please try again later.',
    ...options,
  });
};

export default {
  globalLimiter,
  createGlobalLimiter,
  authLimiter,
  aiLimiter,
  reportLimiter,
  rateLimitHandler,
};
