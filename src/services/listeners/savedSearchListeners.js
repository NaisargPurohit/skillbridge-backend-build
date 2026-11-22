import { on, EVENTS } from '../../utils/events.js';
import { Project } from '../../models/Project.js';
import { User } from '../../models/User.js';
import { SavedSearch } from '../../models/SavedSearch.js';
import { matchesFilters } from '../savedSearchMatcher.js';
import { isPremium } from '../premiumService.js';
import { notify } from '../notificationService.js';
import { now } from '../../utils/time.js';
import { logger } from '../../utils/logger.js';

/**
 * Handles project.published event:
 * 1. Loads saved searches where alertsEnabled: true
 * 2. Evaluates each saved search against the published project using matchesFilters
 * 3. Enforces early-access visibility: non-premium users cannot be alerted before visibleToAllAt
 * 4. Checks premium pass expiry: no alert if pass has expired
 * 5. Notifies the owner once per task per saved search
 *
 * @param {Object} payload - { projectId, orgId, publishedAt }
 */
export const handleProjectPublished = async (payload) => {
  const projectId = payload?.projectId;
  if (!projectId) return;

  const project = await Project.findById(projectId);
  if (!project || project.status !== 'Published' || project.removed) return;

  const currentTime = now();

  // Load only alert-enabled saved searches to avoid scanning unnecessary records
  const savedSearches = await SavedSearch.find({ alertsEnabled: true });

  for (const savedSearch of savedSearches) {
    try {
      // 1. Ensure we notify once per task per saved search
      const alreadyNotified = (savedSearch.notifiedProjectIds || []).some(
        (id) => id.toString() === project._id.toString()
      );
      if (alreadyNotified) {
        continue;
      }

      // 2. Evaluate filter match
      if (!matchesFilters(project, savedSearch.filters)) {
        continue;
      }

      // 3. Load user to check premium pass expiry
      const user = await User.findById(savedSearch.userId);
      if (!user) continue;

      const userIsPremium = isPremium(user, currentTime);

      // Early-access visibility rule:
      // Non-premium user cannot be alerted before the task is visible to all
      const isEarlyAccess =
        project.visibleToAllAt && new Date(project.visibleToAllAt) > currentTime;
      if (!userIsPremium && isEarlyAccess) {
        continue;
      }

      // Saved search alerts require an active premium pass; no alert after pass expires
      if (!userIsPremium) {
        continue;
      }

      // 4. Send notification
      const taskTitle = project.scopeCard?.title || 'New Task';
      await notify(user._id, {
        type: 'saved_search.match',
        title: `New match for "${savedSearch.name}"`,
        message: `Task "${taskTitle}" matches your saved search "${savedSearch.name}".`,
        link: `/projects/${project._id.toString()}`,
      });

      // 5. Update savedSearch state
      savedSearch.lastNotifiedAt = currentTime;
      if (!savedSearch.notifiedProjectIds) {
        savedSearch.notifiedProjectIds = [];
      }
      savedSearch.notifiedProjectIds.push(project._id);
      await savedSearch.save();
    } catch (err) {
      logger.error(
        { err: err.message, savedSearchId: savedSearch._id, projectId },
        'Failed to process saved search alert on project.published'
      );
    }
  }
};

/**
 * Registers saved search event listeners on the event bus.
 */
export const registerSavedSearchListeners = () => {
  on(EVENTS.PROJECT_PUBLISHED, handleProjectPublished);
};

export default {
  handleProjectPublished,
  registerSavedSearchListeners,
};
