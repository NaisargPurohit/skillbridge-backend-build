import { Project } from '../models/Project.js';
import logger from '../utils/logger.js';

/**
 * Weekly job: deletes Draft projects that have been untouched for 60 days.
 *
 * @param {Date} currentTime
 * @returns {Promise<{ deletedCount: number }>}
 */
export const runDraftCleanup = async (currentTime) => {
  const now = currentTime instanceof Date ? currentTime : new Date(currentTime);
  const cutoff = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);

  const result = await Project.deleteMany({
    status: 'Draft',
    updatedAt: { $lt: cutoff },
  });

  logger.info({ deletedCount: result.deletedCount, cutoff }, 'Cleaned up stale draft projects');
  return { deletedCount: result.deletedCount };
};

export default runDraftCleanup;

