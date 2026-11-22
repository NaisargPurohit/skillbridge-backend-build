import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/errors.js';
import { ChatSession } from '../models/ChatSession.js';
import chatbotService from '../services/chatbotService.js';
import proposalService from '../services/proposalService.js';
import scopeCardBuilderService from '../services/scopeCardBuilderService.js';
import roadmapService from '../services/roadmapService.js';
import resumeService from '../services/resumeService.js';

/**
 * Send message to AI help chatbot grounded in FAQ and server context.
 * POST /api/ai/chat
 */
export const chat = asyncHandler(async (req, res) => {
  const result = await chatbotService.handleChatMessage(req.user.id, req.body);
  res.status(200).json({
    success: true,
    data: result,
  });
});

/**
 * Get user's own chat session by ID.
 * GET /api/ai/chat/:sessionId
 */
export const getSession = asyncHandler(async (req, res) => {
  const { sessionId } = req.params;
  const session = await ChatSession.findById(sessionId);

  if (!session || session.userId.toString() !== req.user.id.toString()) {
    throw new AppError(404, 'NOT_FOUND', 'Chat session not found');
  }

  res.status(200).json({
    success: true,
    data: session.toJSON(),
  });
});

/**
 * Delete user's own chat session by ID.
 * DELETE /api/ai/chat/:sessionId
 */
export const deleteSession = asyncHandler(async (req, res) => {
  const { sessionId } = req.params;
  const session = await ChatSession.findById(sessionId);

  if (!session || session.userId.toString() !== req.user.id.toString()) {
    throw new AppError(404, 'NOT_FOUND', 'Chat session not found');
  }

  await ChatSession.deleteOne({ _id: sessionId });

  res.status(200).json({
    success: true,
    data: {
      message: 'Chat session deleted successfully',
    },
  });
});

/**
 * Draft an honest application cover note for a student.
 * POST /api/ai/proposal
 */
export const createProposalDraft = asyncHandler(async (req, res) => {
  const result = await proposalService.draftProposal(req.user.id, req.body.projectId, {
    providerOverride: req.body.providerOverride || null,
  });

  res.status(200).json({
    success: true,
    data: result,
  });
});

/**
 * Turn requester's rough paragraph into draft Scope Clarity Card.
 * POST /api/ai/scope-card
 */
export const createScopeCardDraft = asyncHandler(async (req, res) => {
  const result = await scopeCardBuilderService.buildScopeCard(req.body.text, {
    userId: req.user.id || req.user._id,
    providerOverride: req.body.providerOverride || null,
  });

  res.status(200).json({
    success: true,
    data: result,
  });
});

/**
 * Generate skill gap roadmap and encouraging summary.
 * POST /api/ai/roadmap
 */
export const createRoadmap = asyncHandler(async (req, res) => {
  const result = await roadmapService.getRoadmap(req.user.id, {
    providerOverride: req.body?.providerOverride || null,
  });

  res.status(200).json({
    success: true,
    data: result,
  });
});

/**
 * Draft a resume section or LinkedIn summary from verified Impact Passport data.
 * POST /api/ai/resume
 */
export const createResumeDraft = asyncHandler(async (req, res) => {
  const result = await resumeService.generateDraft(req.user.id, {
    style: req.body.style,
    providerOverride: req.body?.providerOverride || null,
  });

  res.status(200).json({
    success: true,
    data: result,
  });
});

export default {
  chat,
  getSession,
  deleteSession,
  createProposalDraft,
  createScopeCardDraft,
  createRoadmap,
  createResumeDraft,
};
