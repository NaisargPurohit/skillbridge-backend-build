import express from 'express';
import { getDBState } from '../config/db.js';
import { ok } from '../utils/response.js';

const router = express.Router();

router.get('/health', (req, res) => {
  return ok(res, {
    status: 'ok',
    uptime: process.uptime(),
    db: getDBState(),
  });
});

export default router;
