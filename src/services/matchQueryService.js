import { Project } from '../models/Project.js';
import { StudentProfile } from '../models/StudentProfile.js';
import { Application } from '../models/Application.js';
import { ActivityDay } from '../models/ActivityDay.js';
import { Organisation } from '../models/Organisation.js';
import { buildVisibilityFilter } from './visibility.js';
import { isPremium } from './premiumService.js';
import { scoreMatch, toPreview, toFull } from './matchService.js';
import { howToImprove, friendlyText } from './matchImprovementService.js';
import { now, istDateString } from '../utils/time.js';
import { AppError } from '../utils/errors.js';

/**
 * Calculates active platform days for a user in the last 30 days.
 *
 * @param {string|import('mongoose').Types.ObjectId} userId
 * @param {Date|string|number} [clockNow=null]
 * @returns {Promise<number>}
 */
export const getActiveDaysLast30 = async (userId, clockNow = null) => {
  if (!userId) return 0;
  const currentTime = clockNow instanceof Date ? clockNow : (clockNow ? new Date(clockNow) : now());
  const endDate = istDateString(currentTime);
  const startTimestamp = currentTime.getTime() - 29 * 24 * 3600 * 1000;
  const startDate = istDateString(new Date(startTimestamp));

  return await ActivityDay.countDocuments({
    userId,
    date: { $gte: startDate, $lte: endDate },
    $or: [{ count: { $gt: 0 } }, { freezeUsed: true }],
  });
};

/**
 * Retrieves the top 3 visible Published tasks for a student that:
 * 1. The student has not applied to
 * 2. Have at least one required skill in common with the student
 * Chosen from the latest 200 visible tasks, scored and sorted by match total descending.
 *
 * @param {Object} user - Authenticated student user
 * @param {Date|string|number} [clockNow=null]
 * @returns {Promise<Array<Object>>}
 */
export const getMatchesForStudent = async (user, clockNow = null) => {
  if (!user || !user._id) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }

  const currentTime = clockNow instanceof Date ? clockNow : (clockNow ? new Date(clockNow) : now());
  const profile = await StudentProfile.findOne({ userId: user._id }).lean();

  const studentSkills = profile?.skills || [];
  const studentSkillNames = studentSkills
    .map((s) => s.name?.toLowerCase().trim())
    .filter(Boolean);

  // If student has no skills, no projects can have at least one required skill in common
  if (studentSkillNames.length === 0) {
    return [];
  }

  // 1. Fetch all projects the student has applied to
  const appliedDocs = await Application.find({ studentId: user._id })
    .select('projectId')
    .lean();
  const appliedProjectIds = appliedDocs.map((a) => a.projectId);

  // 2. Build filter: visible Published tasks, not applied to, at least one skill in common
  const baseFilter = buildVisibilityFilter(user, currentTime);
  const filter = {
    ...baseFilter,
    'scopeCard.skills.name': { $in: studentSkillNames },
  };

  if (appliedProjectIds.length > 0) {
    filter._id = { $nin: appliedProjectIds };
  }

  // 3. Select from latest 200 visible tasks
  const candidateProjects = await Project.find(filter)
    .sort({ publishedAt: -1, _id: -1 })
    .limit(200)
    .lean();

  if (candidateProjects.length === 0) {
    return [];
  }

  // 4. Retrieve active days count
  const activeDaysLast30 = await getActiveDaysLast30(user._id, currentTime);

  // 5. Score candidates
  const scoredCandidates = candidateProjects.map((project) => {
    const matchResult = scoreMatch({
      profile,
      project,
      activeDaysLast30,
      now: currentTime,
    });
    const preview = toPreview(matchResult);
    return {
      project,
      preview,
      total: preview.total,
    };
  });

  // 6. Sort by total descending; secondary sort by publishedAt descending
  scoredCandidates.sort((a, b) => {
    if (b.total !== a.total) {
      return b.total - a.total;
    }
    const dateB = new Date(b.project.publishedAt || 0).getTime();
    const dateA = new Date(a.project.publishedAt || 0).getTime();
    return dateB - dateA;
  });

  // 7. Pick top 3
  const top3 = scoredCandidates.slice(0, 3);

  // 8. Single-query batch organisation lookup
  const orgIds = [...new Set(top3.map((item) => item.project.orgId?.toString()).filter(Boolean))];
  const organisations =
    orgIds.length > 0
      ? await Organisation.find({ _id: { $in: orgIds } })
          .select('name status')
          .lean()
      : [];
  const orgMap = new Map(organisations.map((o) => [o._id.toString(), o]));

  const isUserPrem = isPremium(user, currentTime);

  // 9. Format each as a preview plus the task summary
  return top3.map(({ project, preview }) => {
    const org = orgMap.get(project.orgId?.toString()) || {};
    const isEarly = Boolean(isUserPrem && project.visibleToAllAt && new Date(project.visibleToAllAt) > currentTime);
    return {
      total: preview.total,
      reason: preview.reason,
      id: project._id.toString(),
      title: project.scopeCard?.title ?? '',
      summary: project.scopeCard?.summary ?? '',
      skills: project.scopeCard?.skills ?? [],
      effortHours: project.scopeCard?.effortHours ?? null,
      dueDate: project.scopeCard?.dueDate ?? null,
      compensation: project.scopeCard?.compensation ?? 'volunteer',
      amountInr: project.scopeCard?.amountInr ?? null,
      isGreen: Boolean(project.scopeCard?.isGreen),
      sdgTags: project.scopeCard?.sdgTags ?? [],
      organisation: {
        name: org.name ?? '',
        verified: org.status === 'verified',
      },
      publishedAt: project.publishedAt,
      visibleToAllAt: project.visibleToAllAt ?? null,
      earlyAccess: isEarly,
    };
  });
};

/**
 * Returns match preview ({ total, reason }) for a single project for the student.
 *
 * @param {string} projectId
 * @param {Object} user - Authenticated student user
 * @param {Date|string|number} [clockNow=null]
 * @returns {Promise<{ total: number, reason: string }>}
 */
export const getProjectMatchPreview = async (projectId, user, clockNow = null) => {
  if (!user || !user._id) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }

  const currentTime = clockNow instanceof Date ? clockNow : (clockNow ? new Date(clockNow) : now());
  const project = await Project.findById(projectId).lean();

  if (!project || project.removed) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  if (project.status === 'Draft') {
    throw new AppError(403, 'FORBIDDEN', 'Cannot view match for draft project');
  }

  const visibilityQuery = { _id: projectId, ...buildVisibilityFilter(user, currentTime) };
  const isVisible = await Project.findOne(visibilityQuery);
  if (!isVisible) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  const profile = (await StudentProfile.findOne({ userId: user._id }).lean()) || {
    skills: [],
    weeklyHours: 0,
    ratingCount: 0,
    ratingAvg: 0,
    onTimeRate: 0,
    sdgInterests: [],
    interests: [],
  };

  const activeDaysLast30 = await getActiveDaysLast30(user._id, currentTime);

  const matchResult = scoreMatch({
    profile,
    project,
    activeDaysLast30,
    now: currentTime,
  });

  return toPreview(matchResult);
};

/**
 * Returns full explainable match breakdown for a single project for a premium student.
 * Includes every component with score, weight and details, matched/missing skills with levels,
 * availability numbers, reliability inputs, simulated improvements, and friendly text.
 *
 * @param {string} projectId
 * @param {Object} user - Authenticated student user
 * @param {Object} [options={}]
 * @returns {Promise<Object>}
 */
export const getProjectMatchFull = async (projectId, user, options = {}) => {
  if (!user || (!user._id && !user.id)) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }

  const userId = user._id || user.id;
  const currentTime = options.now instanceof Date ? options.now : (options.now ? new Date(options.now) : now());
  const project = await Project.findById(projectId).lean();

  if (!project || project.removed) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  if (project.status === 'Draft') {
    throw new AppError(403, 'FORBIDDEN', 'Cannot view match for draft project');
  }

  const visibilityQuery = { _id: projectId, ...buildVisibilityFilter(user, currentTime) };
  const isVisible = await Project.findOne(visibilityQuery);
  if (!isVisible) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  const profile = (await StudentProfile.findOne({ userId }).lean()) || {
    skills: [],
    weeklyHours: 0,
    ratingCount: 0,
    ratingAvg: 0,
    onTimeRate: 0,
    sdgInterests: [],
    interests: [],
  };

  const activeDaysLast30 = await getActiveDaysLast30(userId, currentTime);

  const matchResult = scoreMatch({
    profile,
    project,
    activeDaysLast30,
    now: currentTime,
  });

  const fullResult = toFull(matchResult);

  const improvements = howToImprove(profile, project, {
    activeDaysLast30,
    now: currentTime,
  });

  const friendly = await friendlyText(matchResult, project, {
    userId,
    providerOverride: options.providerOverride || null,
  });

  return {
    ...fullResult,
    improvements,
    friendlyText: friendly.text,
    textSource: friendly.textSource,
  };
};

export default {
  getActiveDaysLast30,
  getMatchesForStudent,
  getProjectMatchPreview,
  getProjectMatchFull,
};

