import { asyncHandler } from '../utils/asyncHandler.js';
import feedbackService from '../services/feedbackService.js';

/**
 * POST /api/projects/:id/feedback
 * Submits feedback for an Accepted project (blind until both sides submit or 7 days pass).
 */
export const submitFeedback = asyncHandler(async (req, res) => {
  const result = await feedbackService.submitFeedback(
    req.user._id,
    req.params.id,
    req.body
  );
  res.status(201).json({
    success: true,
    data: result,
  });
});

/**
 * GET /api/projects/:id/feedback
 * Gets feedback status for the caller, concealing counterpart review if unrevealed.
 */
export const getProjectFeedback = asyncHandler(async (req, res) => {
  const result = await feedbackService.getProjectFeedback(
    req.user._id,
    req.params.id
  );
  res.status(200).json({
    success: true,
    data: result,
  });
});

export default {
  submitFeedback,
  getProjectFeedback,
};
