import { Submission } from '../models/Submission.js';
import { Project } from '../models/Project.js';
import { StudentProfile } from '../models/StudentProfile.js';
import { Organisation } from '../models/Organisation.js';
import { transition } from './projectStateMachine.js';
import { AppError } from '../utils/errors.js';
import { emit, EVENTS } from '../utils/events.js';
import { now } from '../utils/time.js';

/**
 * Submits work links for an assigned project.
 * Only the assigned student can submit.
 * Transitions project to 'Submitted'.
 *
 * @param {string} projectId
 * @param {Object} user - Authenticated student user
 * @param {Object} data - { links, note }
 * @returns {Promise<import('../models/Submission.js').Submission>}
 */
export const submitWork = async (projectId, user, data = {}) => {
  const project = await Project.findById(projectId);
  if (!project || project.removed) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  // Assigned student check
  if (!project.assignedTo || project.assignedTo.toString() !== user._id.toString()) {
    throw new AppError(403, 'FORBIDDEN', 'Only the assigned student can submit work for this project');
  }

  // State machine transition to 'Submitted' (allowed only from Assigned or Revision)
  transition(project, 'Submitted', user);

  const prevSubmissionsCount = await Submission.countDocuments({ projectId: project._id });
  const revisionNo = prevSubmissionsCount + 1;

  // Determine late status relative to stored dueDate
  const currentTime = now();
  const isLate = project.scopeCard?.dueDate ? currentTime > new Date(project.scopeCard.dueDate) : false;

  project.status = 'Submitted';
  await project.save();

  const submission = await Submission.create({
    projectId: project._id,
    studentId: user._id,
    revisionNo,
    links: data.links,
    note: (data.note || '').trim(),
    isLate,
    status: 'submitted',
    createdAt: currentTime,
  });

  emit(EVENTS.SUBMISSION_CREATED, {
    submissionId: submission._id.toString(),
    projectId: project._id.toString(),
    studentId: user._id.toString(),
    requesterId: project.createdBy.toString(),
    projectTitle: project.scopeCard?.title,
    revisionNo,
    isLate,
    submission,
  });

  return submission;
};

/**
 * Lists submissions for a project. Accessible by the assigned student or project owner requester.
 *
 * @param {string} projectId
 * @param {Object} user - Authenticated user
 * @returns {Promise<Array<import('../models/Submission.js').Submission>>}
 */
export const listSubmissions = async (projectId, user) => {
  const project = await Project.findById(projectId);
  if (!project) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  const isAssigned = project.assignedTo && project.assignedTo.toString() === user._id.toString();
  const isTeamMember =
    Array.isArray(project.team) &&
    project.team.some((id) => id.toString() === user._id.toString());

  let isOwner = false;
  if (user.role === 'requester') {
    const org = await Organisation.findOne({ ownerId: user._id });
    if (org && org._id.toString() === project.orgId.toString()) {
      isOwner = true;
    }
  }

  if (!isAssigned && !isTeamMember && !isOwner && user.role !== 'moderator') {
    throw new AppError(403, 'FORBIDDEN', 'You do not have access to view submissions for this project');
  }

  const submissions = await Submission.find({ projectId: project._id })
    .sort({ revisionNo: -1, createdAt: -1 })
    .lean();

  return submissions.map((sub) => ({
    id: sub._id.toString(),
    ...sub,
    _id: sub._id.toString(),
  }));
};

/**
 * Reviews the latest submission: either requests a revision or accepts the work.
 * Owner requester only.
 *
 * @param {string} submissionId
 * @param {Object} user - Authenticated requester user
 * @param {Object} body - { action: 'accept' | 'request_revision', comment }
 * @returns {Promise<import('../models/Submission.js').Submission>}
 */
export const reviewSubmission = async (submissionId, user, { action, comment } = {}) => {
  const submission = await Submission.findById(submissionId);
  if (!submission) {
    throw new AppError(404, 'SUBMISSION_NOT_FOUND', 'Submission not found');
  }

  const project = await Project.findById(submission.projectId);
  if (!project) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  // Owner check by organisation
  const org = await Organisation.findOne({ ownerId: user._id });
  if (!org || org._id.toString() !== project.orgId.toString()) {
    throw new AppError(403, 'FORBIDDEN', 'Only the project owner can review submissions');
  }

  // Must be the latest submission
  const latestSubmission = await Submission.findOne({ projectId: project._id }).sort({ revisionNo: -1 });
  if (!latestSubmission || latestSubmission._id.toString() !== submission._id.toString()) {
    throw new AppError(400, 'NOT_LATEST_SUBMISSION', 'Can only review the latest submission');
  }

  // Must still be in 'submitted' status
  if (submission.status !== 'submitted') {
    if (submission.status === 'accepted') {
      throw new AppError(409, 'SUBMISSION_ALREADY_ACCEPTED', 'Submission has already been accepted');
    }
    throw new AppError(400, 'SUBMISSION_NOT_REVIEWABLE', `Cannot review submission in status '${submission.status}'`);
  }

  if (action === 'request_revision') {
    if (!comment || typeof comment !== 'string' || comment.trim().length === 0) {
      throw new AppError(400, 'COMMENT_REQUIRED', 'Comment is required when requesting a revision');
    }

    const limit = project.scopeCard?.revisionLimit ?? 2;
    const revisionsRequestedSoFar = await Submission.countDocuments({
      projectId: project._id,
      status: 'revision_requested',
    });

    if (revisionsRequestedSoFar >= limit) {
      throw new AppError(
        409,
        'REVISION_LIMIT_REACHED',
        `Revision limit of ${limit} reached. You must accept the work or report the task.`
      );
    }

    // State machine transition to 'Revision'
    transition(project, 'Revision', user);

    project.status = 'Revision';
    await project.save();

    submission.status = 'revision_requested';
    submission.requesterComment = comment.trim();
    submission.decidedAt = now();
    await submission.save();

    emit(EVENTS.REVISION_REQUESTED, {
      submissionId: submission._id.toString(),
      projectId: project._id.toString(),
      studentId: submission.studentId.toString(),
      requesterUserId: user._id.toString(),
      projectTitle: project.scopeCard?.title,
      comment: submission.requesterComment,
    });

    return submission;
  }

  if (action === 'accept') {
    // State machine transition to 'Accepted'
    transition(project, 'Accepted', user);

    const decisionTime = now();
    project.status = 'Accepted';
    project.acceptedAt = decisionTime;
    await project.save();

    submission.status = 'accepted';
    submission.requesterComment = comment ? comment.trim() : '';
    submission.decidedAt = decisionTime;
    await submission.save();

    // Increment tasksCompleted and calculate updated onTimeRate for every team member
    const allMembers = (Array.isArray(project.team) && project.team.length > 0)
      ? project.team
      : [submission.studentId];

    for (const memberId of allMembers) {
      const memberProfile = await StudentProfile.findOne({ userId: memberId });
      if (memberProfile) {
        const allAccepted = await Submission.find({
          studentId: memberId,
          status: 'accepted',
        }).lean();

        const totalAccepted = allAccepted.length;
        const onTimeAccepted = allAccepted.filter((s) => !s.isLate).length;
        const onTimeRate = totalAccepted > 0 ? Math.round((onTimeAccepted / totalAccepted) * 100) : (submission.isLate ? 0 : 100);

        memberProfile.tasksCompleted = (memberProfile.tasksCompleted || 0) + 1;
        memberProfile.onTimeRate = onTimeRate;
        await memberProfile.save();
      }
    }

    emit(EVENTS.SUBMISSION_ACCEPTED, {
      projectId: project._id.toString(),
      studentId: submission.studentId.toString(),
      teamMembers: allMembers.map((m) => m.toString()),
      requesterUserId: user._id.toString(),
      isLate: submission.isLate,
      submissionId: submission._id.toString(),
      projectTitle: project.scopeCard?.title,
    });

    return submission;
  }

  throw new AppError(400, 'INVALID_ACTION', "Action must be 'accept' or 'request_revision'");
};

export default {
  submitWork,
  listSubmissions,
  reviewSubmission,
};
