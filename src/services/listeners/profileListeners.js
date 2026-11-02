import { on, EVENTS } from '../../utils/events.js';
import { logger } from '../../utils/logger.js';
import { StudentProfile } from '../../models/StudentProfile.js';

let isRegistered = false;

/**
 * Registers listeners for student profile-related domain events.
 */
export const registerProfileListeners = () => {
  if (isRegistered) {
    return;
  }
  isRegistered = true;

  on(EVENTS.USER_REGISTERED, async (payload) => {
    try {
      const userId = payload?.userId || payload?.user?._id || payload?.user?.id || payload?.id;
      const role = payload?.role || payload?.user?.role;

      if (role === 'student' && userId) {
        const existing = await StudentProfile.findOne({ userId });
        if (!existing) {
          logger.info({ userId }, 'Auto-creating student profile on registration');
          try {
            await StudentProfile.create({
              userId,
              bio: '',
              skills: [],
              interests: [],
              sdgInterests: [],
              weeklyHours: 0,
              links: [],
              passportVisible: false,
              profileCompletedAwarded: false,
              ratingAvg: 0,
              ratingCount: 0,
              onTimeRate: 0,
              tasksCompleted: 0,
            });
          } catch (createErr) {
            if (createErr.code !== 11000) {
              throw createErr;
            }
          }
        }
      }
    } catch (err) {
      logger.error({ err, payload }, 'Failed to auto-create student profile');
    }
  });
};

/**
 * Resets listener registration flag (useful for test isolation).
 */
export const resetProfileListeners = () => {
  isRegistered = false;
};

export default registerProfileListeners;
