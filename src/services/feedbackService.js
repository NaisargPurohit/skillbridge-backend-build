import { Feedback } from '../models/Feedback.js';
import { Project } from '../models/Project.js';
import { Organisation } from '../models/Organisation.js';
import { StudentProfile } from '../models/StudentProfile.js';
import { transition } from './projectStateMachine.js';
import {
  STUDENT_RATING_DIMENSIONS,
  REQUESTER_RATING_DIMENSIONS,
  computeOverallRating,
  isValidFeedbackTag,
} from '../config/feedbackTags.js';
import { AppError } from '../utils/errors.js';
import { emit, EVENTS } from '../utils/events.js';
import { now } from '../utils/time.js';
import logger from '../utils/logger.js';

/**
 * Formats a Feedback document into a standard plain object.
 *
 * @param {Object} feedback
 * @returns {Object|null}
 */
export const formatFeedback = (feedback) => {
  if (!feedback) return null;
  const doc = feedback.toObject ? feedback.toObject() : feedback;
  return {
    id: (doc.id || doc._id).toString(),
    projectId: doc.projectId.toString(),
    fromUserId: doc.fromUserId.toString(),
    toUserId: doc.toUserId.toString(),
    fromRole: doc.fromRole,
    ratings: doc.ratings,
    overall: doc.overall,
    tags: doc.tags || [],
    comment: doc.comment || '',
    revealAt: doc.revealAt,
    revealedAt: doc.revealedAt || null,
    createdAt: doc.createdAt,
  };
};

/**
 * Updates a student's profile rating statistics using a running average.
 *
 * @param {string|mongoose.Types.ObjectId} studentUserId
 * @param {number} ratingOverall
 * @returns {Promise<Object|null>}
 */
export const updateStudentRating = async (studentUserId, ratingOverall) => {
  const profile = await StudentProfile.findOne({ userId: studentUserId });
  if (!profile) return null;

  const oldCount = profile.ratingCount || 0;
  const oldAvg = profile.ratingAvg || 0;
  const newCount = oldCount + 1;
  const newAvg = Number(((oldAvg * oldCount + ratingOverall) / newCount).toFixed(1));

  profile.ratingCount = newCount;
  profile.ratingAvg = newAvg;
  await profile.save();
  return profile;
};

/**
 * Updates an organisation's rating statistics using a running average.
 *
 * @param {string|mongoose.Types.ObjectId} orgId
 * @param {number} ratingOverall
 * @returns {Promise<Object|null>}
 */
export const updateOrganisationRating = async (orgId, ratingOverall) => {
  const org = await Organisation.findById(orgId);
  if (!org) return null;

  const oldCount = org.ratingCount || 0;
  const oldAvg = org.ratingAvg || 0;
  const newCount = oldCount + 1;
  const newAvg = Number(((oldAvg * oldCount + ratingOverall) / newCount).toFixed(1));

  org.ratingCount = newCount;
  org.ratingAvg = newAvg;
  await org.save();
  return org;
};

/**
 * Validates rating dimensions and values for the submitting role.
 *
 * @param {string} fromRole
 * @param {Record<string, number>} ratings
 */
const validateDimensions = (fromRole, ratings = {}) => {
  const expected = fromRole === 'student' ? STUDENT_RATING_DIMENSIONS : REQUESTER_RATING_DIMENSIONS;
  const keys = Object.keys(ratings);

  if (keys.length !== expected.length || !expected.every((dim) => keys.includes(dim))) {
    throw new AppError(
      400,
      'INVALID_RATING_DIMENSIONS',
      `Feedback from ${fromRole} must include ratings for exactly: ${expected.join(', ')}`
    );
  }

  for (const dim of expected) {
    const val = ratings[dim];
    if (!Number.isInteger(val) || val < 1 || val > 5) {
      throw new AppError(
        400,
        'INVALID_RATING_VALUE',
        `Rating for "${dim}" must be an integer between 1 and 5`
      );
    }
  }
};

/**
 * Submits feedback for an Accepted project.
 *
 * @param {string} userId - Authenticated user ID
 * @param {string} projectId - Target project ID
 * @param {Object} payload - { ratings, tags, comment }
 * @param {Date} [clockNow=null] - Injectable clock for deterministic tests
 * @returns {Promise<Object>} Formatted created feedback
 */
export const submitFeedback = async (userId, projectId, payload, clockNow = null) => {
  const project = await Project.findById(projectId);
  if (!project || project.removed) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  const org = await Organisation.findById(project.orgId);
  const teamMemberIds = (Array.isArray(project.team) && project.team.length > 0)
    ? project.team.map((m) => m.toString())
    : (project.assignedTo ? [project.assignedTo.toString()] : []);

  const isStudent = teamMemberIds.includes(userId.toString());
  const isRequester =
    (project.createdBy && project.createdBy.toString() === userId.toString()) ||
    (org && org.ownerId && org.ownerId.toString() === userId.toString());

  if (!isStudent && !isRequester) {
    throw new AppError(403, 'FORBIDDEN', 'Only the assigned student or project owner can submit feedback');
  }

  if (project.status !== 'Accepted') {
    throw new AppError(
      409,
      'PROJECT_NOT_ACCEPTED',
      `Feedback can only be submitted for projects in Accepted status (current: ${project.status})`
    );
  }

  const fromRole = isStudent ? 'student' : 'requester';
  let toUserId;
  if (isStudent) {
    toUserId = project.createdBy;
  } else {
    if (payload.toUserId) {
      if (!teamMemberIds.includes(payload.toUserId.toString())) {
        throw new AppError(400, 'INVALID_RECIPIENT', 'Target user is not an assigned member of this project');
      }
      toUserId = payload.toUserId;
    } else {
      if (teamMemberIds.length > 1) {
        throw new AppError(400, 'RECIPIENT_REQUIRED', 'toUserId is required when submitting feedback for a team task');
      }
      toUserId = project.assignedTo;
    }
  }

  const existingFeedback = await Feedback.findOne({
    projectId: project._id,
    fromUserId: userId,
    toUserId,
  });
  if (existingFeedback) {
    throw new AppError(409, 'ALREADY_SUBMITTED', 'You have already submitted feedback for this project');
  }

  validateDimensions(fromRole, payload.ratings);

  const tags = payload.tags || [];
  if (tags.length > 5) {
    throw new AppError(400, 'INVALID_FEEDBACK_TAGS', 'Cannot have more than 5 tags');
  }
  if (new Set(tags).size !== tags.length) {
    throw new AppError(400, 'DUPLICATE_FEEDBACK_TAGS', 'Duplicate feedback tags are not allowed');
  }
  for (const tag of tags) {
    if (!isValidFeedbackTag(tag)) {
      throw new AppError(400, 'INVALID_FEEDBACK_TAG', `Tag "${tag}" is not a valid feedback tag`);
    }
  }

  const comment = (payload.comment || '').trim();
  if (comment.length > 500) {
    throw new AppError(400, 'COMMENT_TOO_LONG', 'Comment cannot exceed 500 characters');
  }

  const currentTime = clockNow instanceof Date ? clockNow : (clockNow ? new Date(clockNow) : now());
  const overall = computeOverallRating(payload.ratings);

  // RevealAt calculation: createdAt of the first review + 7 days
  const firstReview = await Feedback.findOne({ projectId: project._id }).sort({ createdAt: 1 });
  let revealAt;
  if (firstReview) {
    revealAt = firstReview.revealAt;
  } else {
    revealAt = new Date(currentTime.getTime() + 7 * 24 * 60 * 60 * 1000);
  }

  const feedback = await Feedback.create({
    projectId: project._id,
    fromUserId: userId,
    toUserId,
    fromRole,
    ratings: payload.ratings,
    overall,
    tags,
    comment,
    revealAt,
    revealedAt: null,
    createdAt: currentTime,
  });

  // Always emit feedback.submitted
  emit(EVENTS.FEEDBACK_SUBMITTED, {
    feedbackId: feedback._id.toString(),
    projectId: project._id.toString(),
    fromUserId: userId.toString(),
    toUserId: toUserId.toString(),
    fromRole,
    overall,
    ratings: payload.ratings,
  });

  // Check if all expected reviews now exist (for solo tasks: 2; for team of N: 2 * N)
  const expectedReviewsCount = teamMemberIds.length * 2;
  const allReviews = await Feedback.find({ projectId: project._id });
  if (allReviews.length >= expectedReviewsCount) {
    // All expected reviews exist -> reveal all immediately
    await Feedback.updateMany(
      { projectId: project._id },
      { $set: { revealedAt: currentTime } }
    );
    feedback.revealedAt = currentTime;

    // Transition project to Closed via state machine
    transition(project, 'Closed', { _id: userId, role: fromRole });
    project.status = 'Closed';
    project.closedAt = currentTime;
    await project.save();

    // Update running average aggregates on StudentProfile and Organisation
    for (const rev of allReviews) {
      if (rev.fromRole === 'student') {
        // Student reviewed requester -> update Organisation
        await updateOrganisationRating(project.orgId, rev.overall);
      } else if (rev.fromRole === 'requester') {
        // Requester reviewed student -> update StudentProfile for that specific student
        await updateStudentRating(rev.toUserId, rev.overall);
      }
    }

    // Emit feedback.revealed
    emit(EVENTS.FEEDBACK_REVEALED, {
      projectId: project._id.toString(),
      projectTitle: project.scopeCard?.title,
      studentId: project.assignedTo.toString(),
      requesterId: project.createdBy.toString(),
    });
  }

  return formatFeedback(feedback);
};

/**
 * Gets feedback for a project, strictly concealing the counterpart review if not yet revealed.
 *
 * @param {string} userId - Authenticated user ID
 * @param {string} projectId - Target project ID
 * @param {Date} [clockNow=null] - Injectable clock
 * @returns {Promise<Object>}
 */
export const getProjectFeedback = async (userId, projectId, clockNow = null) => {
  const project = await Project.findById(projectId);
  if (!project || project.removed) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  const org = await Organisation.findById(project.orgId);
  const teamMemberIds = (Array.isArray(project.team) && project.team.length > 0)
    ? project.team.map((m) => m.toString())
    : (project.assignedTo ? [project.assignedTo.toString()] : []);

  const isStudent = teamMemberIds.includes(userId.toString());
  const isRequester =
    (project.createdBy && project.createdBy.toString() === userId.toString()) ||
    (org && org.ownerId && org.ownerId.toString() === userId.toString());

  if (!isStudent && !isRequester) {
    throw new AppError(403, 'FORBIDDEN', 'Only assigned team members or project owner can view feedback');
  }

  const currentTime = clockNow instanceof Date ? clockNow : (clockNow ? new Date(clockNow) : now());
  const reviews = await Feedback.find({ projectId: project._id });

  let myReview;
  let counterpartReview;
  if (isStudent) {
    myReview = reviews.find((r) => r.fromUserId.toString() === userId.toString());
    counterpartReview = reviews.find(
      (r) => r.toUserId.toString() === userId.toString() && r.fromRole === 'requester'
    );
  } else {
    myReview = reviews.find((r) => r.fromUserId.toString() === userId.toString());
    counterpartReview = reviews.find((r) => r.fromRole === 'student');
  }

  const isRevealed = Boolean(
    reviews.some((r) => r.revealedAt) ||
    reviews.some((r) => r.revealAt && currentTime >= r.revealAt) ||
    project.status === 'Closed'
  );

  return {
    revealed: isRevealed,
    myFeedback: myReview ? formatFeedback(myReview) : null,
    counterpartSubmitted: Boolean(counterpartReview),
    counterpartFeedback: isRevealed && counterpartReview ? formatFeedback(counterpartReview) : null,
    otherPartySubmitted: Boolean(counterpartReview),
    otherPartyFeedback: isRevealed && counterpartReview ? formatFeedback(counterpartReview) : null,
  };
};

/**
 * Finds unrevealed reviews whose revealAt has passed, reveals them, closes the project,
 * and updates aggregates.
 *
 * @param {Date} [clockNow=null] - Current timestamp or injected clock
 * @returns {Promise<{ revealedCount: number, projectsClosed: number }>}
 */
export const revealDueFeedback = async (clockNow = null) => {
  const currentTime = clockNow instanceof Date ? clockNow : (clockNow ? new Date(clockNow) : now());

  const unrevealedReviews = await Feedback.find({
    revealedAt: null,
    revealAt: { $lte: currentTime },
  });

  if (unrevealedReviews.length === 0) {
    return { revealedCount: 0, projectsClosed: 0 };
  }

  // Group by projectId
  const projectGroups = new Map();
  for (const rev of unrevealedReviews) {
    const pid = rev.projectId.toString();
    if (!projectGroups.has(pid)) {
      projectGroups.set(pid, []);
    }
    projectGroups.get(pid).push(rev);
  }

  let projectsClosed = 0;

  for (const [pid, reviewsForProject] of projectGroups.entries()) {
    const reviewIds = reviewsForProject.map((r) => r._id);
    await Feedback.updateMany(
      { _id: { $in: reviewIds } },
      { $set: { revealedAt: currentTime } }
    );

    const project = await Project.findById(pid);
    if (project) {
      if (project.status === 'Accepted') {
        try {
          transition(project, 'Closed');
          project.status = 'Closed';
          project.closedAt = currentTime;
          await project.save();
          projectsClosed++;
        } catch (err) {
          logger.warn({ err: err.message, projectId: pid }, 'Failed to close project during revealDueFeedback');
        }
      }

      for (const rev of reviewsForProject) {
        if (rev.fromRole === 'student') {
          await updateOrganisationRating(project.orgId, rev.overall);
        } else if (rev.fromRole === 'requester') {
          await updateStudentRating(rev.toUserId, rev.overall);
        }
      }

      emit(EVENTS.FEEDBACK_REVEALED, {
        projectId: project._id.toString(),
        projectTitle: project.scopeCard?.title,
        studentId: project.assignedTo?.toString(),
        requesterId: project.createdBy?.toString(),
      });
    }
  }

  return {
    revealedCount: unrevealedReviews.length,
    projectsClosed,
  };
};

export default {
  submitFeedback,
  getProjectFeedback,
  revealDueFeedback,
  formatFeedback,
  updateStudentRating,
  updateOrganisationRating,
};
