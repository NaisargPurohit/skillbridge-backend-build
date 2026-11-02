import { Organisation } from '../models/Organisation.js';
import { AppError } from '../utils/errors.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/**
 * Middleware: Loads the requester's organisation, attaches it to req,
 * and returns 403 ORG_NOT_VERIFIED if not found or not verified.
 */
export const requireVerifiedOrg = asyncHandler(async (req, res, next) => {
  if (!req.user) {
    return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
  }

  const org = await Organisation.findOne({ ownerId: req.user._id });

  if (!org || org.status !== 'verified') {
    return next(
      new AppError(
        403,
        'ORG_NOT_VERIFIED',
        'A verified organisation is required to perform this action'
      )
    );
  }

  req.organisation = org;
  req.org = org;
  return next();
});

export default requireVerifiedOrg;

