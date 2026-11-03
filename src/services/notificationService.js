import mongoose from 'mongoose';
import { Notification } from '../models/Notification.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { paginate, pageResult } from '../utils/paginate.js';
import { now } from '../utils/time.js';

/**
 * Creates an in-app notification.
 * Never throws an error into the caller: logs the error and continues.
 *
 * @param {string|mongoose.Types.ObjectId} userId - Recipient user ID
 * @param {Object} payload - Notification data
 * @param {string} payload.type - Notification event type
 * @param {string} payload.title - Notification title
 * @param {string} payload.message - Notification message
 * @param {string} [payload.link=''] - Optional in-app link
 * @returns {Promise<import('../models/Notification.js').Notification|null>}
 */
export const notify = async (userId, { type, title, message, link = '' }) => {
  try {
    if (!userId || !type || !title || !message) {
      logger.warn(
        { userId, type, title },
        'Skipping notification dispatch: missing required fields'
      );
      return null;
    }

    const notification = await Notification.create({
      userId,
      type,
      title: title.trim(),
      message: message.trim(),
      link: (link || '').trim(),
      readAt: null,
      createdAt: now(),
    });

    return notification;
  } catch (err) {
    logger.error(
      { err: err.message, userId, type },
      'Failed to create in-app notification; continuing safely'
    );
    return null;
  }
};

/**
 * Lists notifications for a user with optional unread filter and pagination.
 *
 * @param {string|mongoose.Types.ObjectId} userId
 * @param {Object} options
 * @param {boolean} [options.unreadOnly=false]
 * @param {number} [options.page=1]
 * @param {number} [options.limit=20]
 * @returns {Promise<{ items: Array, total: number, page: number, limit: number }>}
 */
export const list = async (userId, { unreadOnly = false, page = 1, limit = 20 } = {}) => {
  const filter = { userId };
  if (unreadOnly) {
    filter.readAt = null;
  }

  const { page: p, limit: l, skip } = paginate({ page, limit });

  const [items, total] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(l)
      .lean(),
    Notification.countDocuments(filter),
  ]);

  const formattedItems = items.map((doc) => ({
    id: doc._id.toString(),
    userId: doc.userId.toString(),
    type: doc.type,
    title: doc.title,
    message: doc.message,
    link: doc.link,
    readAt: doc.readAt,
    createdAt: doc.createdAt,
  }));

  return pageResult(formattedItems, total, p, l);
};

/**
 * Retrieves the count of unread notifications for a user.
 *
 * @param {string|mongoose.Types.ObjectId} userId
 * @returns {Promise<number>}
 */
export const unreadCount = async (userId) => {
  return Notification.countDocuments({ userId, readAt: null });
};

/**
 * Marks a specific notification as read.
 * Enforces ownership: cross-user access throws 404 NOTIFICATION_NOT_FOUND.
 *
 * @param {string|mongoose.Types.ObjectId} userId
 * @param {string} id - Notification ID
 * @returns {Promise<import('../models/Notification.js').Notification>}
 */
export const markRead = async (userId, id) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found');
  }

  const notification = await Notification.findOne({ _id: id, userId });
  if (!notification) {
    throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found');
  }

  if (!notification.readAt) {
    notification.readAt = now();
    await notification.save();
  }

  return notification;
};

/**
 * Marks all unread notifications for a user as read.
 *
 * @param {string|mongoose.Types.ObjectId} userId
 * @returns {Promise<{ updatedCount: number }>}
 */
export const markAllRead = async (userId) => {
  const readTimestamp = now();
  const result = await Notification.updateMany(
    { userId, readAt: null },
    { $set: { readAt: readTimestamp } }
  );

  return { updatedCount: result.modifiedCount };
};

export const notificationService = {
  notify,
  list,
  unreadCount,
  markRead,
  markAllRead,
};

export default notificationService;
