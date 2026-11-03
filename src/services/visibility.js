/**
 * Visibility filter module for SkillBridge tasks/projects.
 *
 * NOTE: The early-access prompt (Prompt 30) will extend this function
 * to account for the 6-hour early access window for premium users.
 * Every list and search query must go through this function.
 *
 * @param {Object} [user=null] - The authenticated user requesting the query
 * @param {Date} [currentTime=null] - Injectable clock reference for current time
 * @returns {Object} MongoDB query filter ensuring only visible projects are returned
 */
export const buildVisibilityFilter = (user = null, currentTime = null) => {
  void user;
  void currentTime;

  return {
    status: 'Published',
    removed: false,
  };
};

export default {
  buildVisibilityFilter,
};

