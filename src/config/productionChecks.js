import config from './env.js';
import { logger } from '../utils/logger.js';
import { getAllowedOrigins } from '../middleware/security.js';
import { getAuthCookieOptions } from '../utils/cookies.js';

/**
 * Validates production safety requirements at startup.
 * Fails fast by throwing an Error if critical production constraints are violated.
 *
 * @param {typeof config} [cfg=config] Configuration object to validate
 * @param {typeof logger} [log=logger] Logger instance
 * @returns {{ passed: boolean, skipped?: boolean }}
 */
export const runProductionSafetyChecks = (cfg = config, log = logger) => {
  if (cfg.NODE_ENV !== 'production') {
    return { passed: true, skipped: true };
  }

  // 1. JWT_SECRET check (fail fast if shorter than 32 characters)
  if (!cfg.JWT_SECRET || cfg.JWT_SECRET.length < 32) {
    throw new Error(
      `Production safety check failed: JWT_SECRET must be at least 32 characters long in production (current length: ${
        cfg.JWT_SECRET?.length || 0
      })`
    );
  }

  // 2. CLIENT_ORIGIN check (fail fast if not HTTPS)
  const origins = getAllowedOrigins(cfg.CLIENT_ORIGIN);
  if (!origins || origins.length === 0) {
    throw new Error(
      'Production safety check failed: CLIENT_ORIGIN must be configured in production'
    );
  }

  const insecureOrigins = origins.filter((origin) => !origin.startsWith('https://'));
  if (insecureOrigins.length > 0) {
    throw new Error(
      `Production safety check failed: CLIENT_ORIGIN must use HTTPS in production. Insecure origins: ${insecureOrigins.join(
        ', '
      )}`
    );
  }

  // 3. Cookie security check (fail fast if cookies are not secure in production)
  const cookieOpts = getAuthCookieOptions({
    secure:
      cfg.COOKIE_SECURE !== undefined
        ? Boolean(cfg.COOKIE_SECURE)
        : cfg.NODE_ENV === 'production',
  });
  if (cfg.COOKIE_SECURE === false || cookieOpts.secure !== true) {
    throw new Error(
      'Production safety check failed: Auth cookies must be configured as secure (secure: true) in production'
    );
  }

  // 4. LLM provider check (warn only if mock in production; fail fast if gemini lacks key or model)
  if (cfg.LLM_PROVIDER === 'mock') {
    log.warn(
      { provider: cfg.LLM_PROVIDER },
      'Production warning: LLM_PROVIDER is configured as "mock" while in production mode. Set LLM_PROVIDER and GEMINI_API_KEY/GEMINI_MODEL for live AI integration.'
    );
  } else if (cfg.LLM_PROVIDER === 'gemini') {
    if (!cfg.GEMINI_API_KEY || !String(cfg.GEMINI_API_KEY).trim()) {
      throw new Error(
        'Production safety check failed: GEMINI_API_KEY must be set when LLM_PROVIDER=gemini'
      );
    }
    if (!cfg.GEMINI_MODEL || !String(cfg.GEMINI_MODEL).trim()) {
      throw new Error(
        'Production safety check failed: GEMINI_MODEL must be set when LLM_PROVIDER=gemini'
      );
    }
  }

  return { passed: true, skipped: false };
};

export default runProductionSafetyChecks;
