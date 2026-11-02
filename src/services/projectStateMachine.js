import { AppError } from '../utils/errors.js';

export const PROJECT_STATUSES = Object.freeze([
  'Draft',
  'Published',
  'Assigned',
  'Submitted',
  'Revision',
  'Accepted',
  'Closed',
]);

/**
 * Transition table for the SkillBridge project lifecycle:
 * Draft -> Published -> Assigned -> Submitted -> (Revision <-> Submitted) -> Accepted -> Closed.
 */
export const PROJECT_TRANSITIONS = Object.freeze({
  Draft: ['Published'],
  Published: ['Assigned'],
  Assigned: ['Submitted'],
  Submitted: ['Revision', 'Accepted'],
  Revision: ['Submitted'],
  Accepted: ['Closed'],
  Closed: [],
});

export const transitionTable = PROJECT_TRANSITIONS;

/**
 * Transitions a project to a new status according to the project state machine.
 * Throws 409 ILLEGAL_TRANSITION if the transition is not allowed.
 *
 * @param {Object} project - Project document or object with a status property
 * @param {string} toStatus - Desired target status
 * @param {Object} [actor=null] - Optional user performing the transition
 * @returns {Object} Updated project
 */
export const transition = (project, toStatus, actor = null) => {
  void actor; // Actor parameter reserved for audit/permissions across prompts

  if (!project || typeof project !== 'object' || !project.status) {
    throw new AppError(400, 'INVALID_PROJECT', 'Invalid project object provided for status transition');
  }

  const currentStatus = project.status;
  const allowed = PROJECT_TRANSITIONS[currentStatus] || [];

  if (!allowed.includes(toStatus)) {
    throw new AppError(
      409,
      'ILLEGAL_TRANSITION',
      `Illegal transition from '${currentStatus}' to '${toStatus}'`
    );
  }

  project.status = toStatus;
  return project;
};

export default {
  PROJECT_STATUSES,
  PROJECT_TRANSITIONS,
  transitionTable,
  transition,
};
