import { Project } from '../models/Project.js';
import { Submission } from '../models/Submission.js';
import { emit, EVENTS } from '../utils/events.js';
import logger from '../utils/logger.js';

/**
 * Daily 00:30 job: for tasks in Assigned status where dueDate is more than 3 days past
 * and there is no submission, sets project.ghostFlagged true once and emits
 * assignment.ghosted with { projectId, studentId }.
 *
 * @param {Date} currentTime
 * @returns {Promise<{ ghostFlaggedCount: number }>}
 */
export const runGhostCheck = async (currentTime) => {
  const now = currentTime instanceof Date ? currentTime : new Date(currentTime);
  const cutoff = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);

  const projects = await Project.find({
    status: 'Assigned',
    removed: false,
    ghostFlagged: { $ne: true },
    assignedTo: { $ne: null },
    'scopeCard.dueDate': { $lt: cutoff },
  });

  let ghostFlaggedCount = 0;

  for (const project of projects) {
    const submissionCount = await Submission.countDocuments({ projectId: project._id });
    if (submissionCount === 0) {
      const updated = await Project.findOneAndUpdate(
        {
          _id: project._id,
          status: 'Assigned',
          ghostFlagged: { $ne: true },
        },
        {
          $set: { ghostFlagged: true },
        },
        { new: true }
      );

      if (updated) {
        ghostFlaggedCount++;
        emit(EVENTS.ASSIGNMENT_GHOSTED, {
          projectId: updated._id.toString(),
          studentId: updated.assignedTo.toString(),
          requesterId: updated.createdBy ? updated.createdBy.toString() : undefined,
          projectTitle: updated.scopeCard?.title,
        });
        logger.info(
          { projectId: updated._id, studentId: updated.assignedTo },
          'Task flagged as ghosted and assignment.ghosted emitted'
        );
      }
    }
  }

  return { ghostFlaggedCount };
};

export default runGhostCheck;

