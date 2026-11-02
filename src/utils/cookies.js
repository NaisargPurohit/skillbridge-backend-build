import config from '../config/env.js';

/**
 * Parses a duration string (e.g., '7d', '24h', '60m', '3600s') or number of seconds/ms into milliseconds.
 * Defaults to 7 days if unparseable or omitted.
 *
 * @param {string|number} duration
 * @returns {number} duration in milliseconds
 */
export const parseDurationToMs = (duration) => {
  if (typeof duration === 'number') {
    return duration > 0 ? duration : 7 * 24 * 60 * 60 * 1000;
  }

  if (typeof duration !== 'string') {
    return 7 * 24 * 60 * 60 * 1000;
  }

  const trimmed = duration.trim();
  const match = trimmed.match(/^(\d+(?:\.\d+)?)\s*([a-zA-Z]+)?$/);
  if (!match) {
    const parsed = Number(trimmed);
    return !Number.isNaN(parsed) && parsed > 0 ? parsed : 7 * 24 * 60 * 60 * 1000;
  }

  const val = parseFloat(match[1]);
  const unit = (match[2] || 'ms').toLowerCase();

  switch (unit) {
    case 'd':
    case 'day':
    case 'days':
      return Math.round(val * 24 * 60 * 60 * 1000);
    case 'h':
    case 'hr':
    case 'hrs':
    case 'hour':
    case 'hours':
      return Math.round(val * 60 * 60 * 1000);
    case 'm':
    case 'min':
    case 'mins':
    case 'minute':
    case 'minutes':
      return Math.round(val * 60 * 1000);
    case 's':
    case 'sec':
    case 'secs':
      case 'second':
    case 'seconds':
      return Math.round(val * 1000);
    case 'ms':
    case 'millisecond':
    case 'milliseconds':
      return Math.round(val);
    default:
      return 7 * 24 * 60 * 60 * 1000;
  }
};

/**
 * Builds the standard options for setting the authentication JWT cookie.
 * - httpOnly: always true
 * - secure: true in production (or configured via COOKIE_SECURE)
 * - sameSite: 'lax' in development; in production defaults to 'none' (or 'strict'/'lax' if configured)
 * - maxAge: derived in milliseconds from JWT_EXPIRES_IN (defaulting to 7d)
 *
 * @param {Object} [overrides={}] Optional overrides for cookie settings
 * @returns {import('express').CookieOptions}
 */
export const getAuthCookieOptions = (overrides = {}) => {
  const isProduction =
    process.env.NODE_ENV === 'production' || config.NODE_ENV === 'production';

  const defaultSameSite = isProduction
    ? config.COOKIE_SAME_SITE || 'none'
    : 'lax';

  const isSecure =
    config.COOKIE_SECURE !== undefined ? Boolean(config.COOKIE_SECURE) : isProduction;

  const maxAge = parseDurationToMs(config.JWT_EXPIRES_IN || '7d');

  return {
    httpOnly: true,
    secure: isSecure,
    sameSite: defaultSameSite,
    maxAge,
    ...overrides,
  };
};

export default getAuthCookieOptions;
