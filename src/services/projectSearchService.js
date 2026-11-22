import { Project } from '../models/Project.js';
import { Organisation } from '../models/Organisation.js';
import { buildVisibilityFilter } from './visibility.js';
import { isPremium } from './premiumService.js';
import { paginate, pageResult } from '../utils/paginate.js';
import { now } from '../utils/time.js';

/**
 * Escapes characters with special meaning in regular expressions.
 *
 * @param {string} str
 * @returns {string}
 */
export const escapeRegex = (str = '') => {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

/**
 * Builds the MongoDB query filter from validated search parameters.
 * Always combines with buildVisibilityFilter(user, now).
 *
 * @param {Object} query - Validated search query parameters
 * @param {Object} [user=null] - Authenticated user
 * @param {Date} [currentTime] - Current timestamp
 * @returns {Object} MongoDB query filter
 */
export const buildProjectFilter = (query = {}, user = null, currentTime = now()) => {
  const baseFilter = buildVisibilityFilter(user, currentTime);
  const filter = { ...baseFilter };

  // Text search on title (weight 3), summary (weight 1), skills (weight 2)
  if (query.q && query.q.trim()) {
    filter.$text = { $search: query.q.trim() };
  }

  // Skill filter (comma-separated, any match)
  if (query.skill) {
    const skills = query.skill
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (skills.length > 0) {
      filter['scopeCard.skills.name'] = { $in: skills };
    }
  }

  // Effort range filter (1 - 40 hours)
  if (query.effortMin !== undefined || query.effortMax !== undefined) {
    filter['scopeCard.effortHours'] = {};
    if (query.effortMin !== undefined) {
      filter['scopeCard.effortHours'].$gte = query.effortMin;
    }
    if (query.effortMax !== undefined) {
      filter['scopeCard.effortHours'].$lte = query.effortMax;
    }
  }

  // Due before filter
  if (query.dueBefore) {
    filter['scopeCard.dueDate'] = { $lte: new Date(query.dueBefore) };
  }

  // Compensation filter (paid | volunteer)
  if (query.comp) {
    filter['scopeCard.compensation'] = query.comp;
  }

  // Green initiative flag filter (true | false)
  if (query.green !== undefined) {
    filter['scopeCard.isGreen'] = query.green;
  }

  // SDG tags filter (comma-separated integers 1-17, any match)
  if (query.sdg) {
    const sdgList = query.sdg
      .split(',')
      .map((s) => parseInt(s.trim(), 10))
      .filter((n) => !isNaN(n) && n >= 1 && n <= 17);
    if (sdgList.length > 0) {
      filter['scopeCard.sdgTags'] = { $in: sdgList };
    }
  }

  return filter;
};

/**
 * Searches and paginates published projects with sorting and summary projections.
 * Fetches associated organisation data in a single query to eliminate N+1 overhead.
 *
 * @param {Object} query - Validated query parameters
 * @param {Object} [user=null] - Authenticated user
 * @param {Date} [currentTime] - Current timestamp
 * @returns {Promise<{ items: Array, total: number, page: number, limit: number }>}
 */
export const searchProjects = async (query = {}, user = null, currentTime = now()) => {
  const { page, limit, skip } = paginate(query);
  const filter = buildProjectFilter(query, user, currentTime);

  const hasTextSearch = Boolean(query.q && query.q.trim());
  const sort = query.sort || 'newest';

  let sortObj = {};
  const projection = {
    _id: 1,
    orgId: 1,
    publishedAt: 1,
    visibleToAllAt: 1,
    scopeCard: 1,
  };

  if (hasTextSearch && sort === 'relevance') {
    projection.score = { $meta: 'textScore' };
    sortObj = { score: { $meta: 'textScore' } };
  } else if (sort === 'due') {
    sortObj = { 'scopeCard.dueDate': 1, _id: 1 };
  } else if (sort === 'effort') {
    sortObj = { 'scopeCard.effortHours': 1, _id: 1 };
  } else {
    // 'newest' default
    sortObj = { publishedAt: -1, _id: -1 };
  }

  const [total, projects] = await Promise.all([
    Project.countDocuments(filter),
    Project.find(filter, projection)
      .sort(sortObj)
      .skip(skip)
      .limit(limit)
      .lean(),
  ]);

  // Fetch organisation summary data in a single query (zero N+1)
  const orgIds = [...new Set(projects.map((p) => p.orgId?.toString()).filter(Boolean))];
  const organisations =
    orgIds.length > 0
      ? await Organisation.find({ _id: { $in: orgIds } })
          .select('name status')
          .lean()
      : [];

  const orgMap = new Map(organisations.map((o) => [o._id.toString(), o]));
  const isUserPrem = isPremium(user, currentTime);

  // Project summary response items only: never include applicant data
  const items = projects.map((p) => {
    const org = orgMap.get(p.orgId?.toString()) || {};
    const isEarly = Boolean(isUserPrem && p.visibleToAllAt && new Date(p.visibleToAllAt) > currentTime);
    return {
      id: p._id.toString(),
      title: p.scopeCard?.title ?? '',
      summary: p.scopeCard?.summary ?? '',
      skills: p.scopeCard?.skills ?? [],
      effortHours: p.scopeCard?.effortHours ?? null,
      dueDate: p.scopeCard?.dueDate ?? null,
      compensation: p.scopeCard?.compensation ?? 'volunteer',
      amountInr: p.scopeCard?.amountInr ?? null,
      isGreen: Boolean(p.scopeCard?.isGreen),
      sdgTags: p.scopeCard?.sdgTags ?? [],
      organisation: {
        name: org.name ?? '',
        verified: org.status === 'verified',
      },
      publishedAt: p.publishedAt,
      visibleToAllAt: p.visibleToAllAt ?? null,
      earlyAccess: isEarly,
    };
  });

  return pageResult(items, total, page, limit);
};

export default {
  escapeRegex,
  buildProjectFilter,
  searchProjects,
};

