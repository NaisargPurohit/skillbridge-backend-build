import config from '../config/env.js';
import { logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';

// eslint-disable-next-line no-unused-vars
export const errorHandler = (err, req, res, next) => {
  let status = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'Internal server error';
  let details;

  if (err instanceof AppError) {
    status = err.status;
    code = err.code;
    message = err.message;
    details = err.details;
  } else if (err.name === 'ZodError') {
    status = 400;
    code = 'VALIDATION_ERROR';
    message = 'Validation failed';
    details = err.issues
      ? err.issues.map((i) => ({
          field: i.path.join('.'),
          message: i.message,
        }))
      : undefined;
  } else if (err.name === 'ValidationError') {
    status = 400;
    code = 'VALIDATION_ERROR';
    message = err.message || 'Validation failed';
    details = err.errors
      ? Object.values(err.errors).map((e) => ({
          field: e.path,
          message: e.message,
        }))
      : undefined;
  } else if (err.code === 11000) {
    status = 409;
    code = 'DUPLICATE';
    message = 'A resource with that identifier already exists';
    details = err.keyValue
      ? Object.entries(err.keyValue).map(([field, val]) => ({
          field,
          message: `${field} '${val}' already exists`,
        }))
      : undefined;
  } else if (err.name === 'CastError') {
    status = 400;
    code = 'CAST_ERROR';
    message = `Invalid ${err.path}: ${err.value}`;
    details = [{ field: err.path, message: `Invalid ${err.path}` }];
  } else if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    status = 401;
    code = err.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN';
    message = err.name === 'TokenExpiredError' ? 'Token has expired' : 'Invalid token';
  } else if (err.message && err.message.includes('not allowed by CORS')) {
    status = 403;
    code = 'FORBIDDEN';
    message = err.message;
  } else {
    // Unhandled 500 error
    status = 500;
    code = 'INTERNAL_ERROR';
    const isProd = process.env.NODE_ENV === 'production' || config.NODE_ENV === 'production';
    message = isProd ? 'Internal server error' : err.message || 'Internal server error';
  }

  // Log error with request context (redacting secrets automatically via pino logger)
  if (status >= 500) {
    logger.error(
      {
        err: {
          name: err.name,
          message: err.message,
          stack: err.stack,
        },
        requestId: req.id,
        method: req.method,
        url: req.originalUrl,
      },
      'Unhandled Server Error'
    );
  } else {
    logger.warn(
      {
        code,
        status,
        message,
        requestId: req.id,
        method: req.method,
        url: req.originalUrl,
      },
      'Client Request Error'
    );
  }

  const errorPayload = {
    code,
    message,
  };

  if (details !== null && details !== undefined) {
    errorPayload.details = details;
  }

  const isProduction = process.env.NODE_ENV === 'production' || config.NODE_ENV === 'production';

  // Ensure no stack trace leaks in production
  if (!isProduction && status === 500 && err.stack) {
    errorPayload.stack = err.stack;
  }

  return res.status(status).json({
    success: false,
    error: errorPayload,
  });
};

export default errorHandler;
