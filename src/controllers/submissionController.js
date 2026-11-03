import { asyncHandler } from '../utils/asyncHandler.js';
import * as submissionService from '../services/submissionService.js';

export const submitWork = asyncHandler(async (req, res) => {
  const submission = await submissionService.submitWork(
    req.params.id,
    req.user,
    req.body
  );
  res.status(201).json({
    success: true,
    data: submission,
  });
});

export const listSubmissions = asyncHandler(async (req, res) => {
  const submissions = await submissionService.listSubmissions(
    req.params.id,
    req.user
  );
  res.status(200).json({
    success: true,
    data: submissions,
  });
});

export const reviewSubmission = asyncHandler(async (req, res) => {
  const submission = await submissionService.reviewSubmission(
    req.params.id,
    req.user,
    req.body
  );
  res.status(200).json({
    success: true,
    data: submission,
  });
});

export default {
  submitWork,
  listSubmissions,
  reviewSubmission,
};

