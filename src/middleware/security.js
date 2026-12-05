import helmet from 'helmet';
import cors from 'cors';
import mongoSanitize from 'express-mongo-sanitize';
import config from '../config/env.js';

/**
 * Parses CLIENT_ORIGIN config into an array of allowed origins.
 * Supports comma-separated strings or single origin.
 *
 * @param {string} clientOrigin
 * @returns {string[]}
 */
export const getAllowedOrigins = (clientOrigin = config.CLIENT_ORIGIN) => {
  if (!clientOrigin) return [];
  return clientOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
};

/**
 * Creates and configures CORS middleware with strict origin allowlist.
 * Ensures credentials: true and prevents wildcard (*) origins.
 *
 * @param {string[]|string} [allowedOrigins]
 * @returns {import('express').RequestHandler}
 */
export const createCorsMiddleware = (allowedOrigins) => {
  const allowlist = Array.isArray(allowedOrigins)
    ? allowedOrigins
    : getAllowedOrigins(allowedOrigins);

  return cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g. mobile apps, curl, server-to-server)
      if (!origin) {
        return callback(null, true);
      }

      if (allowlist.includes(origin)) {
        return callback(null, true);
      }

      return callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'x-request-id',
      'x-access-token',
      'Idempotency-Key',
    ],
    exposedHeaders: ['x-request-id'],
  });
};

/**
 * Applies all security baseline middleware to the Express application:
 * 1. Disables 'x-powered-by'
 * 2. Configures 'trust proxy' based on env (TRUST_PROXY)
 * 3. Applies helmet for secure HTTP response headers
 * 4. Applies strict CORS with origin allowlist
 * 5. Applies express-mongo-sanitize to scrub keys containing '$' or '.'
 *
 * @param {import('express').Express} app
 */
export const applySecurityMiddleware = (app) => {
  // 1. Disable x-powered-by header
  app.disable('x-powered-by');

  // 2. Configure trust proxy (needed when deployed behind reverse proxies like Render)
  const trustProxyEnv = config.TRUST_PROXY;
  if (trustProxyEnv) {
    if (trustProxyEnv === 'true' || trustProxyEnv === '1') {
      app.set('trust proxy', 1);
    } else if (trustProxyEnv === 'false' || trustProxyEnv === '0') {
      app.set('trust proxy', false);
    } else {
      const num = Number(trustProxyEnv);
      app.set('trust proxy', Number.isNaN(num) ? trustProxyEnv : num);
    }
  }

  // 3. Helmet security headers
  app.use(helmet());

  // 4. CORS protection
  app.use(createCorsMiddleware());

  // 5. MongoDB query injection sanitization (strips keys starting with $ or containing .)
  app.use(
    mongoSanitize({
      replaceWith: '_',
    })
  );
};

export default applySecurityMiddleware;
