import request from 'supertest';
import express from 'express';
import { z } from 'zod';
import { validate } from '../../src/middleware/validate.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { requestId } from '../../src/middleware/requestId.js';
import { AppError } from '../../src/utils/errors.js';
import config from '../../src/config/env.js';

describe('Integration: Error Handling and Validation Shape', () => {
  let app;

  beforeAll(() => {
    app = express();
    app.use(requestId);
    app.use(express.json());

    // Test route with validation
    const testSchema = z.object({
      title: z.string().min(3, 'Title must be at least 3 chars'),
      coins: z.number().int().positive('Coins must be positive'),
    });

    app.post('/api/test-validate', validate(testSchema, 'body'), (req, res) => {
      res.json({ success: true, data: req.body });
    });

    // Test route that throws unhandled 500 error
    app.get('/api/test-unhandled-error', () => {
      throw new Error('Secret database connection password leaked in raw error');
    });

    // Test route that throws AppError
    app.get('/api/test-app-error', () => {
      throw new AppError(409, 'ILLEGAL_TRANSITION', 'Cannot transition draft to accepted');
    });

    // Test route that simulates MongoDB duplicate key 11000
    app.get('/api/test-duplicate-error', () => {
      const err = new Error('E11000 duplicate key error collection');
      err.code = 11000;
      err.keyValue = { email: 'student@campus.edu' };
      throw err;
    });

    // Test route that simulates Mongoose CastError
    app.get('/api/test-cast-error', () => {
      const err = new Error('Cast to ObjectId failed');
      err.name = 'CastError';
      err.path = '_id';
      err.value = 'invalid-id';
      throw err;
    });

    // Test route that simulates JWT error
    app.get('/api/test-jwt-error', () => {
      const err = new Error('jwt malformed');
      err.name = 'JsonWebTokenError';
      throw err;
    });

    app.use(errorHandler);
  });

  test('a validation failure has the standard shape with details array', async () => {
    const res = await request(app).post('/api/test-validate').send({ title: 'a', coins: -5 });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        details: [
          { field: 'title', message: 'Title must be at least 3 chars' },
          { field: 'coins', message: 'Coins must be positive' },
        ],
      },
    });
  });

  test('an unhandled error does not leak a stack in production', async () => {
    const originalEnv = config.NODE_ENV;
    try {
      // Set to production mode
      process.env.NODE_ENV = 'production';
      // Test the error handler
      const res = await request(app).get('/api/test-unhandled-error');

      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INTERNAL_ERROR');
      expect(res.body.error.stack).toBeUndefined();
      expect(res.body.stack).toBeUndefined();
    } finally {
      process.env.NODE_ENV = originalEnv;
    }
  });

  test('AppError returns custom status, code, and message in standard envelope', async () => {
    const res = await request(app).get('/api/test-app-error');

    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: 'ILLEGAL_TRANSITION',
        message: 'Cannot transition draft to accepted',
      },
    });
  });

  test('duplicate key 11000 returns 409 DUPLICATE in standard envelope', async () => {
    const res = await request(app).get('/api/test-duplicate-error');

    expect(res.status).toBe(409);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('DUPLICATE');
    expect(res.body.error.details).toBeDefined();
  });

  test('CastError returns 400 CAST_ERROR in standard envelope', async () => {
    const res = await request(app).get('/api/test-cast-error');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('CAST_ERROR');
  });

  test('JWT error returns 401 INVALID_TOKEN in standard envelope', async () => {
    const res = await request(app).get('/api/test-jwt-error');

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_TOKEN');
  });
});
