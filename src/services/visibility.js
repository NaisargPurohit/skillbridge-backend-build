import { isPremium } from './premiumService.js';
import { register, getGuards } from './applyGuards.js';
import { AppError } from '../utils/errors.js';
import { now as getNow } from '../utils/time.js';

/**
 * Visibility filter module for SkillBridge tasks/projects.
 *
 * Moderators, the task's owner and premium users see every Published task;
 * everyone else sees only tasks with visibleToAllAt less than or equal to now.
 * Every list and search query must go through this function.
 *
 * @param {Object} [user=null] - The authenticated user requesting the query
 * @param {Date|string|number} [currentTime=null] - Injectable clock reference for current time
 * @returns {Object} MongoDB query filter ensuring only visible projects are returned
 */
export const buildVisibilityFilter = (user = null, currentTime = null) => {
  const base = {
    status: 'Published',
    removed: false,
  };

  if (!user && !currentTime) {
    return base;
  }

  const time = currentTime instanceof Date
    ? currentTime
    : currentTime
      ? new Date(currentTime)
      : getNow();

  // Moderators and premium users see every Published task
  if (user?.role === 'moderator' || isPremium(user, time)) {
    return base;
  }

  const allowedEarly = [
    { visibleToAllAt: { $lte: time } },
    { visibleToAllAt: null },
    { visibleToAllAt: { $exists: false } },
  ];

  // The task's owner sees their own tasks even before visibleToAllAt
  const userId = user?._id || user?.id;
  if (userId) {
    return {
      ...base,
      $or: [
        ...allowedEarly,
        { createdBy: userId },
      ],
    };
  }

  // Non-premium / anonymous users only see tasks where visibleToAllAt <= time or not set
  return {
    ...base,
    $or: allowedEarly,
  };
};

/**
 * Apply guard that blocks a non-premium student from applying before visibleToAllAt.
 *
 * @param {Object} context - { project, student, application }
 */
export const earlyAccessGuard = async ({ project, student }) => {
  const currentTime = getNow();
  if (project.visibleToAllAt && new Date(project.visibleToAllAt) > currentTime) {
    const isUserPrem = isPremium(student, currentTime);
    if (!isUserPrem && student?.role !== 'moderator') {
      throw new AppError(
        403,
        'NOT_YET_VISIBLE',
        'This task is in the early access window for premium users'
      );
    }
  }
};

/**
 * Registers earlyAccessGuard with the applyGuards registry if not already registered.
 */
export const registerEarlyAccessGuard = () => {
  const currentGuards = getGuards();
  if (!currentGuards.includes(earlyAccessGuard)) {
    register(earlyAccessGuard);
  }
};

// Register guard on load
registerEarlyAccessGuard();

export default {
  buildVisibilityFilter,
  earlyAccessGuard,
  registerEarlyAccessGuard,
};

