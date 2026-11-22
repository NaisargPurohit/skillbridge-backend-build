import { Project } from '../models/Project.js';
import { Application } from '../models/Application.js';
import { Organisation } from '../models/Organisation.js';
import { transition } from './projectStateMachine.js';
import { strictPublishSchema, updatePublishedProjectSchema } from '../validators/projectValidators.js';
import { isPremium } from './premiumService.js';
import { ECONOMY } from '../config/economy.js';
import { AppError } from '../utils/errors.js';
import { emit, EVENTS } from '../utils/events.js';
import { now } from '../utils/time.js';

/**
 * Extracts scopeCard fields from either root level or nested scopeCard object.
 *
 * @param {Object} data
 * @returns {Object}
 */
const extractScopeCard = (data = {}) => {
  const card = data.scopeCard || {};
  return {
    title: card.title !== undefined ? card.title : data.title,
    summary: card.summary !== undefined ? card.summary : data.summary,
    deliverable: card.deliverable !== undefined ? card.deliverable : data.deliverable,
    acceptanceCriteria:
      card.acceptanceCriteria !== undefined
        ? card.acceptanceCriteria
        : card.criteria !== undefined
          ? card.criteria
          : data.acceptanceCriteria !== undefined
            ? data.acceptanceCriteria
            : data.criteria,
    skills: card.skills !== undefined ? card.skills : data.skills,
    effortHours: card.effortHours !== undefined ? card.effortHours : data.effortHours,
    dueDate: card.dueDate !== undefined ? card.dueDate : data.dueDate,
    compensation: card.compensation !== undefined ? card.compensation : data.compensation,
    amountInr: card.amountInr !== undefined ? card.amountInr : data.amountInr,
    revisionLimit: card.revisionLimit !== undefined ? card.revisionLimit : data.revisionLimit,
    sdgTags: card.sdgTags !== undefined ? card.sdgTags : data.sdgTags,
    isGreen: card.isGreen !== undefined ? card.isGreen : data.isGreen,
    supervisorNote: card.supervisorNote !== undefined ? card.supervisorNote : data.supervisorNote,
  };
};

/**
 * Creates a project in Draft status. Allows partial Scope Clarity Cards.
 * Ignores any status sent by the client.
 *
 * @param {Object} user - Authenticated user
 * @param {Object} org - Verified organisation
 * @param {Object} data - Request body
 * @returns {Promise<import('../models/Project.js').Project>}
 */
export const createDraft = async (user, org, data = {}) => {
  const scopeData = extractScopeCard(data);

  const scopeCard = {};
  if (scopeData.title !== undefined) scopeCard.title = scopeData.title.trim();
  if (scopeData.summary !== undefined) scopeCard.summary = scopeData.summary.trim();
  if (scopeData.deliverable !== undefined) scopeCard.deliverable = scopeData.deliverable.trim();
  if (scopeData.acceptanceCriteria !== undefined) scopeCard.acceptanceCriteria = scopeData.acceptanceCriteria;
  if (scopeData.skills !== undefined) scopeCard.skills = scopeData.skills;
  if (scopeData.effortHours !== undefined) scopeCard.effortHours = scopeData.effortHours;
  if (scopeData.dueDate !== undefined) scopeCard.dueDate = scopeData.dueDate;
  if (scopeData.compensation !== undefined) scopeCard.compensation = scopeData.compensation;
  if (scopeData.amountInr !== undefined) scopeCard.amountInr = scopeData.amountInr;
  if (scopeData.revisionLimit !== undefined) scopeCard.revisionLimit = scopeData.revisionLimit;
  if (scopeData.sdgTags !== undefined) scopeCard.sdgTags = scopeData.sdgTags;
  if (scopeData.isGreen !== undefined) scopeCard.isGreen = scopeData.isGreen;
  if (scopeData.supervisorNote !== undefined) scopeCard.supervisorNote = scopeData.supervisorNote.trim();

  const resolvedTeamSize = data.teamSize ?? scopeData.teamSize ?? 1;
  scopeCard.teamSize = resolvedTeamSize;

  const project = await Project.create({
    orgId: org._id,
    createdBy: user._id,
    status: 'Draft', // Client status is explicitly ignored
    isUrgent: data.isUrgent ?? false,
    teamSize: resolvedTeamSize,
    scopeCard,
  });

  return project;
};

/**
 * Updates a project.
 * - While Draft: owner can edit full card fields.
 * - While Published with 0 applications: owner can only edit summary, deliverable, acceptanceCriteria.
 * - Any client-sent status is strictly ignored.
 *
 * @param {string} projectId
 * @param {Object} user
 * @param {Object} org
 * @param {Object} data
 * @returns {Promise<import('../models/Project.js').Project>}
 */
export const updateProject = async (projectId, user, org, data = {}) => {
  const project = await Project.findById(projectId);
  if (!project) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  // Owner check by organisation
  if (project.orgId.toString() !== org._id.toString()) {
    throw new AppError(403, 'FORBIDDEN', 'You do not own this project');
  }

  if (project.status === 'Draft') {
    const scopeData = extractScopeCard(data);

    if (scopeData.title !== undefined) project.scopeCard.title = scopeData.title.trim();
    if (scopeData.summary !== undefined) project.scopeCard.summary = scopeData.summary.trim();
    if (scopeData.deliverable !== undefined) project.scopeCard.deliverable = scopeData.deliverable.trim();
    if (scopeData.acceptanceCriteria !== undefined) project.scopeCard.acceptanceCriteria = scopeData.acceptanceCriteria;
    if (scopeData.skills !== undefined) project.scopeCard.skills = scopeData.skills;
    if (scopeData.effortHours !== undefined) project.scopeCard.effortHours = scopeData.effortHours;
    if (scopeData.dueDate !== undefined) project.scopeCard.dueDate = scopeData.dueDate;
    if (scopeData.compensation !== undefined) project.scopeCard.compensation = scopeData.compensation;
    if (scopeData.amountInr !== undefined) project.scopeCard.amountInr = scopeData.amountInr;
    if (scopeData.revisionLimit !== undefined) project.scopeCard.revisionLimit = scopeData.revisionLimit;
    if (scopeData.sdgTags !== undefined) project.scopeCard.sdgTags = scopeData.sdgTags;
    if (scopeData.isGreen !== undefined) project.scopeCard.isGreen = scopeData.isGreen;
    if (scopeData.supervisorNote !== undefined) project.scopeCard.supervisorNote = scopeData.supervisorNote.trim();

    const resolvedUpdatedTeamSize = data.teamSize !== undefined ? data.teamSize : scopeData.teamSize;
    if (resolvedUpdatedTeamSize !== undefined) {
      project.teamSize = resolvedUpdatedTeamSize;
      project.scopeCard.teamSize = resolvedUpdatedTeamSize;
    }

    if (data.isUrgent !== undefined) project.isUrgent = data.isUrgent;

    // Client-sent status is ignored!
    await project.save();
    return project;
  }

  if (project.status === 'Published') {
    // Check if project has applications
    const applicationCount = await Application.countDocuments({ projectId: project._id });

    if (applicationCount > 0) {
      throw new AppError(
        400,
        'CANNOT_EDIT_PROJECT_WITH_APPLICATIONS',
        'Published project with applications cannot be edited'
      );
    }

    // Verify only summary, deliverable, and acceptanceCriteria / criteria are provided
    const allowedKeys = new Set(['summary', 'deliverable', 'acceptanceCriteria', 'criteria', 'scopeCard', 'status']);
    const providedKeys = Object.keys(data);
    for (const key of providedKeys) {
      if (!allowedKeys.has(key)) {
        throw new AppError(
          400,
          'FIELD_RESTRICTION',
          'Published projects only allow editing summary, deliverable, and acceptanceCriteria'
        );
      }
    }

    if (data.scopeCard) {
      const allowedScopeKeys = new Set(['summary', 'deliverable', 'acceptanceCriteria', 'criteria']);
      for (const key of Object.keys(data.scopeCard)) {
        if (!allowedScopeKeys.has(key)) {
          throw new AppError(
            400,
            'FIELD_RESTRICTION',
            'Published projects only allow editing summary, deliverable, and acceptanceCriteria'
          );
        }
      }
    }

    // Strict validation of published project edit fields (enforces criteria length 2-5 and non-empty strings)
    const validationResult = updatePublishedProjectSchema.safeParse(data);
    if (!validationResult.success) {
      const details = validationResult.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      }));
      throw new AppError(400, 'VALIDATION_ERROR', 'Published project update validation failed', details);
    }

    const scopeData = extractScopeCard(data);
    if (scopeData.summary !== undefined) {
      project.scopeCard.summary = scopeData.summary.trim();
    }
    if (scopeData.deliverable !== undefined) {
      project.scopeCard.deliverable = scopeData.deliverable.trim();
    }
    if (scopeData.acceptanceCriteria !== undefined) {
      project.scopeCard.acceptanceCriteria = scopeData.acceptanceCriteria;
    }

    await project.save();
    return project;
  }

  throw new AppError(
    400,
    'PROJECT_NOT_EDITABLE',
    `Only Draft projects or Published projects with zero applications can be edited`
  );
};

/**
 * Publishes a draft project.
 * Runs strict validation on the Scope Clarity Card and enforces dueDate >= 2 days in the future.
 * Transitions status to Published, sets publishedAt and visibleToAllAt, and emits project.published.
 *
 * @param {string} projectId
 * @param {Object} user
 * @param {Object} org
 * @param {Object} [optionalBody={}]
 * @returns {Promise<import('../models/Project.js').Project>}
 */
export const publishProject = async (projectId, user, org, optionalBody = {}) => {
  const project = await Project.findById(projectId);
  if (!project) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  // Owner check by organisation
  if (project.orgId.toString() !== org._id.toString()) {
    throw new AppError(403, 'FORBIDDEN', 'You do not own this project');
  }

  // Status check via state machine transition validation
  if (project.status !== 'Draft') {
    transition(project, 'Published', user); // Throws 409 ILLEGAL_TRANSITION
  }

  // Merge any updates provided in publish body before strict validation
  if (optionalBody && Object.keys(optionalBody).length > 0) {
    const scopeData = extractScopeCard(optionalBody);
    if (scopeData.title !== undefined) project.scopeCard.title = scopeData.title.trim();
    if (scopeData.summary !== undefined) project.scopeCard.summary = scopeData.summary.trim();
    if (scopeData.deliverable !== undefined) project.scopeCard.deliverable = scopeData.deliverable.trim();
    if (scopeData.acceptanceCriteria !== undefined) project.scopeCard.acceptanceCriteria = scopeData.acceptanceCriteria;
    if (scopeData.skills !== undefined) project.scopeCard.skills = scopeData.skills;
    if (scopeData.effortHours !== undefined) project.scopeCard.effortHours = scopeData.effortHours;
    if (scopeData.dueDate !== undefined) project.scopeCard.dueDate = scopeData.dueDate;
    if (scopeData.compensation !== undefined) project.scopeCard.compensation = scopeData.compensation;
    if (scopeData.amountInr !== undefined) project.scopeCard.amountInr = scopeData.amountInr;
    if (scopeData.revisionLimit !== undefined) project.scopeCard.revisionLimit = scopeData.revisionLimit;
    if (scopeData.sdgTags !== undefined) project.scopeCard.sdgTags = scopeData.sdgTags;
    if (scopeData.isGreen !== undefined) project.scopeCard.isGreen = scopeData.isGreen;
    if (scopeData.supervisorNote !== undefined) project.scopeCard.supervisorNote = scopeData.supervisorNote.trim();
  }

  // Strict validation of the Scope Clarity Card
  const cardObj = project.scopeCard.toObject ? project.scopeCard.toObject() : project.scopeCard;
  const validationResult = strictPublishSchema.safeParse(cardObj);

  if (!validationResult.success) {
    const details = validationResult.error.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message,
    }));
    throw new AppError(400, 'VALIDATION_ERROR', 'Scope Clarity Card validation failed', details);
  }

  // Transition using the state machine
  transition(project, 'Published', user);

  const isUrgent = optionalBody.isUrgent !== undefined ? Boolean(optionalBody.isUrgent) : Boolean(project.isUrgent);
  const isVolunteer = (project.scopeCard?.compensation || 'volunteer') === 'volunteer';

  const publishedTime = now();
  const visibleToAllAt = (isUrgent && isVolunteer)
    ? publishedTime
    : new Date(publishedTime.getTime() + ECONOMY.EARLY_ACCESS_HOURS * 60 * 60 * 1000);

  project.isUrgent = isUrgent;
  project.publishedAt = publishedTime;
  project.visibleToAllAt = visibleToAllAt;

  // Atomically update only if status is still Draft to guard against race conditions
  const updatedProject = await Project.findOneAndUpdate(
    {
      _id: project._id,
      status: 'Draft',
      orgId: org._id,
    },
    {
      $set: {
        status: 'Published',
        isUrgent,
        scopeCard: project.scopeCard,
        publishedAt: publishedTime,
        visibleToAllAt,
      },
    },
    { new: true, runValidators: true }
  );

  if (!updatedProject) {
    const reloaded = await Project.findById(project._id);
    if (reloaded && reloaded.status !== 'Draft') {
      transition(reloaded, 'Published', user); // Throws 409 ILLEGAL_TRANSITION
    }
    throw new AppError(409, 'ILLEGAL_TRANSITION', 'Illegal transition from published project');
  }

  // Emit project.published event
  emit(EVENTS.PROJECT_PUBLISHED, {
    projectId: updatedProject._id.toString(),
    orgId: updatedProject.orgId.toString(),
    publishedAt: publishedTime,
  });

  return updatedProject;
};

/**
 * Deletes a draft project. Only owner can delete and only while Draft.
 *
 * @param {string} projectId
 * @param {Object} user
 * @param {Object} org
 * @returns {Promise<{ message: string }>}
 */
export const deleteProject = async (projectId, user, org) => {
  const project = await Project.findById(projectId);
  if (!project) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  // Owner check by organisation
  if (project.orgId.toString() !== org._id.toString()) {
    throw new AppError(403, 'FORBIDDEN', 'You do not own this project');
  }

  if (project.status !== 'Draft') {
    throw new AppError(400, 'CANNOT_DELETE_NON_DRAFT', 'Only draft projects can be deleted');
  }

  // Atomically delete only if status is still Draft to guard against race conditions
  const deleted = await Project.findOneAndDelete({
    _id: project._id,
    status: 'Draft',
    orgId: org._id,
  });

  if (!deleted) {
    throw new AppError(400, 'CANNOT_DELETE_NON_DRAFT', 'Only draft projects can be deleted');
  }

  return { message: 'Project deleted successfully' };
};

/**
 * Retrieves a single project by ID.
 * - Published and later: any authenticated user
 * - Draft: owner only (or moderator)
 * - Removed: moderator only
 *
 * @param {string} projectId
 * @param {Object} user - Authenticated user
 * @returns {Promise<import('../models/Project.js').Project>}
 */
export const getProjectById = async (projectId, user) => {
  const project = await Project.findById(projectId);
  if (!project) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  // Check removed flag
  if (project.removed) {
    if (user.role !== 'moderator') {
      throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
    }
    return project;
  }

  // Draft access check
  if (project.status === 'Draft') {
    const isModerator = user?.role === 'moderator';
    const isCreator = project.createdBy.toString() === user?._id?.toString();

    let isOrgOwner = false;
    if (user?.role === 'requester') {
      const org = await Organisation.findOne({ ownerId: user._id });
      if (org && org._id.toString() === project.orgId.toString()) {
        isOrgOwner = true;
      }
    }

    if (!isModerator && !isCreator && !isOrgOwner) {
      throw new AppError(403, 'FORBIDDEN', 'Draft projects can only be viewed by the owner');
    }
    return project;
  }

  // Published access check
  if (project.status === 'Published') {
    const currentTime = now();
    const isModerator = user?.role === 'moderator';
    const isCreator = project.createdBy.toString() === user?._id?.toString();
    const isUserPrem = isPremium(user, currentTime);
    const isPastEarlyAccess = !project.visibleToAllAt || new Date(project.visibleToAllAt) <= currentTime;

    if (!isModerator && !isCreator && !isUserPrem && !isPastEarlyAccess) {
      throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
    }

    const isEarly = Boolean(isUserPrem && project.visibleToAllAt && new Date(project.visibleToAllAt) > currentTime);
    const resObj = project.toJSON ? project.toJSON() : (project.toObject ? project.toObject() : { ...project });
    resObj.earlyAccess = isEarly;
    return resObj;
  }

  return project;
};

export default {
  createDraft,
  updateProject,
  publishProject,
  deleteProject,
  getProjectById,
};
