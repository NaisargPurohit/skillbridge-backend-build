import { asyncHandler } from '../utils/asyncHandler.js';
import * as notificationService from '../services/notificationService.js';

export const listNotifications = asyncHandler(async (req, res) => {
  const unreadOnly = Boolean(req.query.unread);
  const page = req.query.page;
  const limit = req.query.limit;

  const result = await notificationService.list(req.user._id, {
    unreadOnly,
    page,
    limit,
  });

  res.status(200).json({
    success: true,
    data: result,
  });
});

export const getUnreadCount = asyncHandler(async (req, res) => {
  const count = await notificationService.unreadCount(req.user._id);

  res.status(200).json({
    success: true,
    data: {
      count,
      unreadCount: count,
    },
  });
});

export const markAsRead = asyncHandler(async (req, res) => {
  const notification = await notificationService.markRead(
    req.user._id,
    req.params.id
  );

  res.status(200).json({
    success: true,
    data: notification,
  });
});

export const markAllAsRead = asyncHandler(async (req, res) => {
  const result = await notificationService.markAllRead(req.user._id);

  res.status(200).json({
    success: true,
    data: {
      message: 'All notifications marked as read',
      updatedCount: result.updatedCount,
    },
  });
});

export default {
  listNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
};
