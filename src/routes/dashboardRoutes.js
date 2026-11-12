import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import { getStudentDashboard, getRequesterDashboard } from '../controllers/dashboardController.js';

const router = Router();

// GET /api/dashboard/student - Student dashboard aggregate endpoint
router.get('/student', authenticate, requireRole('student'), getStudentDashboard);

// GET /api/dashboard/requester - Requester dashboard aggregate endpoint
router.get('/requester', authenticate, requireRole('requester'), getRequesterDashboard);

export default router;
