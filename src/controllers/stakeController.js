import { asyncHandler } from '../utils/asyncHandler.js';
import { getMyStakes } from '../services/stakeService.js';

/**
 * GET /api/stakes/me
 * Retrieves the student's active, released, and forfeited stakes.
 */
export const getMyStakesController = asyncHandler(async (req, res) => {
  const studentId = req.user.sub || req.user._id || req.user.id;
  const data = await getMyStakes(studentId);
  res.status(200).json({
    success: true,
    data,
  });
});

export default {
  getMyStakesController,
};
