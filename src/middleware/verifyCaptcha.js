import config from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

const PROVIDER_ENDPOINTS = {
  turnstile: 'https://challenges.cloudflare.com/turnstile/v0/siteverify',
  recaptcha: 'https://www.google.com/recaptcha/api/siteverify',
};

/**
 * Server-side CAPTCHA verification middleware.
 * Supports Cloudflare Turnstile, Google reCAPTCHA, and 'off' (passthrough).
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export const verifyCaptcha = async (req, res, next) => {
  const provider = (process.env.CAPTCHA_PROVIDER || config.CAPTCHA_PROVIDER || 'off').toLowerCase();

  // With provider 'off' (or 'mock' in dev/tests), it passes through cleanly
  if (provider === 'off' || provider === 'mock') {
    return next();
  }

  const endpoint = PROVIDER_ENDPOINTS[provider];
  if (!endpoint) {
    logger.warn({ provider }, 'Unrecognized CAPTCHA provider configured; passing through');
    return next();
  }

  const captchaToken = req.body?.captchaToken;
  if (!captchaToken || typeof captchaToken !== 'string' || !captchaToken.trim()) {
    logger.warn({ provider }, 'CAPTCHA verification failed: missing captchaToken in request body');
    return next(new AppError(400, 'CAPTCHA_FAILED', 'CAPTCHA verification failed: captchaToken is required'));
  }

  const secret = process.env.CAPTCHA_SECRET || config.CAPTCHA_SECRET || '';
  const clientIp = req.ip || req.connection?.remoteAddress || '';

  try {
    const params = new URLSearchParams();
    params.append('secret', secret);
    params.append('response', captchaToken.trim());
    if (clientIp) {
      params.append('remoteip', clientIp);
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
      signal: AbortSignal.timeout(5000), // 5-second timeout
    });

    if (!response.ok) {
      logger.error(
        { status: response.status, statusText: response.statusText, provider },
        'CAPTCHA verification server returned error status'
      );
      return next(new AppError(400, 'CAPTCHA_FAILED', 'CAPTCHA verification failed'));
    }

    const data = await response.json();

    if (data && data.success === true) {
      return next();
    }

    logger.warn(
      { errorCodes: data?.['error-codes'], provider },
      'CAPTCHA verification rejected by provider'
    );
    return next(new AppError(400, 'CAPTCHA_FAILED', 'CAPTCHA verification failed: invalid token'));
  } catch (err) {
    logger.error(
      { err: err.message, name: err.name, provider },
      'CAPTCHA verification network error or timeout'
    );

    // In production, verification outage must fail closed and be logged
    const isProduction = (process.env.NODE_ENV || config.NODE_ENV) === 'production';
    if (isProduction) {
      return next(
        new AppError(400, 'CAPTCHA_FAILED', 'CAPTCHA verification failed: verification service unavailable')
      );
    }

    return next(
      new AppError(400, 'CAPTCHA_FAILED', `CAPTCHA verification failed: ${err.message}`)
    );
  }
};

export default verifyCaptcha;
