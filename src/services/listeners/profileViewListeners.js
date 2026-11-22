import { on, EVENTS } from '../../utils/events.js';
import { logger } from '../../utils/logger.js';
import { User } from '../../models/User.js';
import { Organisation } from '../../models/Organisation.js';
import { ProfileView } from '../../models/ProfileView.js';
import { now as getNow, istDateString } from '../../utils/time.js';

let isRegistered = false;

/**
 * Registers listeners for profile.viewed domain events.
 * Logs profile views by requesters with verified organisations when student is not hidden.
 */
export const registerProfileViewListeners = () => {
  if (isRegistered) {
    return;
  }
  isRegistered = true;

  on(EVENTS.PROFILE_VIEWED, async (payload) => {
    try {
      const studentId = payload?.studentId;
      const viewerId = payload?.viewerId;
      const viewerRole = payload?.viewerRole;
      const source = payload?.source || 'direct';

      // 1. Only requesters are logged
      if (!viewerId || viewerRole !== 'requester') {
        return;
      }

      // 2. Hidden students are never logged
      const student = await User.findById(studentId).select('hidden role').lean();
      if (!student || student.role !== 'student' || student.hidden) {
        return;
      }

      // 3. Must be a requester with a verified organisation
      const org = await Organisation.findOne({
        ownerId: viewerId,
        status: 'verified',
      })
        .select('name')
        .lean();

      if (!org || !org.name) {
        return;
      }

      const currentTime =
        payload.viewedAt instanceof Date
          ? payload.viewedAt
          : payload.viewedAt
            ? new Date(payload.viewedAt)
            : getNow();
      const day = istDateString(currentTime);

      // Deduplicate per organisation per IST day
      await ProfileView.updateOne(
        {
          studentId,
          viewerOrgId: org._id,
          day,
        },
        {
          $setOnInsert: {
            studentId,
            viewerId,
            viewerOrgId: org._id,
            viewerOrgName: org.name,
            source: ['search', 'direct', 'application'].includes(source) ? source : 'direct',
            day,
            viewedAt: currentTime,
          },
        },
        { upsert: true }
      );
    } catch (err) {
      if (err.code === 11000) {
        // Idempotency: duplicate entry for (studentId, viewerOrgId, day)
        return;
      }
      logger.error({ err, payload }, 'Failed to record profile view insight');
    }
  });
};

/**
 * Resets listener registration flag (useful for tests).
 */
export const resetProfileViewListeners = () => {
  isRegistered = false;
};

export default registerProfileViewListeners;
