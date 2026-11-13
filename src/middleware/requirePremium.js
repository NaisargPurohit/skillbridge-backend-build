import { AppError } from '../utils/errors.js';
import { User } from '../models/User.js';
import { isPremium } from '../services/premiumService.js';
import { PREMIUM_PLANS } from '../config/premiumFeatures.js';

/**
 * Middleware enforcing active premium pass for a specific feature.
 * Reads premium status strictly from the database (User.premiumUntil), never from JWT token.
 * Moderators bypass this check.
 *
 * @param {string} featureKey
 * @returns {Function} Express middleware
 */
export const requirePremium = (featureKey) => {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
      }

      // Moderators bypass premium gates
      if (req.user.role === 'moderator') {
        return next();
      }

      const userId = req.user.sub || req.user._id || req.user.id;
      const user = await User.findById(userId).select('premiumUntil role');

      if (!user || !isPremium(user)) {
        throw new AppError(403, 'PREMIUM_REQUIRED', 'Active premium pass required', {
          feature: featureKey,
          plans: PREMIUM_PLANS,
        });
      }

      req.dbUser = user;
      next();
    } catch (err) {
      next(err);
    }
  };
};

export default requirePremium;
