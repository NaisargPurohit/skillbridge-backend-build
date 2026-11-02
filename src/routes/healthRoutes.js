import express from 'express';
import mongoose from 'mongoose';
import config from '../config/env.js';
import { getDBState } from '../config/db.js';
import { ok } from '../utils/response.js';

const router = express.Router();

/**
 * GET /api/health
 * Liveness probe: returns 200 as long as the HTTP process is responsive.
 */
router.get('/health', (req, res) => {
  return ok(res, {
    status: 'ok',
    uptime: process.uptime(),
    db: getDBState(),
  });
});

/**
 * GET /api/health/ready
 * Readiness probe: checks database ping, background job status, and LLM provider configuration.
 * Returns 200 when ready to receive traffic, 503 when dependencies (database) are unavailable.
 */
router.get('/health/ready', async (req, res) => {
  const isDbConnected = mongoose.connection.readyState === 1 && Boolean(mongoose.connection.db);
  let dbPingMs = null;
  let dbError = null;

  if (isDbConnected) {
    try {
      const start = Date.now();
      await mongoose.connection.db.command({ ping: 1 });
      dbPingMs = Date.now() - start;
    } catch (err) {
      dbError = err.message;
    }
  }

  const jobs = { status: 'not configured' };
  const llm = {
    provider: config.LLM_PROVIDER,
    mode: config.LLM_PROVIDER === 'mock' ? 'mock' : 'live',
  };

  const isReady = isDbConnected && dbPingMs !== null;

  if (isReady) {
    return ok(res, {
      status: 'ready',
      uptime: process.uptime(),
      database: {
        status: 'connected',
        pingMs: dbPingMs,
      },
      jobs,
      llm,
    });
  }

  return res.status(503).json({
    success: false,
    error: {
      code: 'SERVICE_UNAVAILABLE',
      message: 'Service not ready: database connection unavailable',
      details: {
        status: 'not_ready',
        database: {
          status: getDBState(),
          ...(dbError ? { error: dbError } : {}),
        },
        jobs,
        llm,
      },
    },
  });
});

export default router;
