import express from 'express';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  listNotificationQuerySchema,
  notificationIdParamSchema,
} from '../validators/notificationValidators.js';
import {
  listNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
} from '../controllers/notificationController.js';

const router = express.Router();

router.use(authenticate);

router.get('/unread-count', getUnreadCount);
router.post('/read-all', markAllAsRead);
router.patch('/:id/read', validate(notificationIdParamSchema, 'params'), markAsRead);
router.get('/', validate(listNotificationQuerySchema, 'query'), listNotifications);

export default router;
