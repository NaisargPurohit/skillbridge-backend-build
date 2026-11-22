/**
 * Pure function that checks if a project satisfies a set of saved search filters.
 * Applies the exact same matching rules as Prompt 8's MongoDB query filter.
 *
 * @param {Object} project - The Project document or plain object
 * @param {Object} [filters={}] - Filter criteria (q, skill, effortMin, effortMax, dueBefore, comp, green, sdg)
 * @returns {boolean} True if the project satisfies all provided filters, false otherwise
 */
export const matchesFilters = (project, filters = {}) => {
  if (!project) return false;
  if (!filters || Object.keys(filters).length === 0) return true;

  const scopeCard = project.scopeCard || {};

  // 1. Text search (q) on title, summary, skills.name
  if (filters.q && typeof filters.q === 'string' && filters.q.trim()) {
    const rawTerms = filters.q
      .toLowerCase()
      .split(/[\s,._\-/:;!?'"()[\]{}]+/)
      .filter(Boolean);

    if (rawTerms.length > 0) {
      const titleTokens = (scopeCard.title || '')
        .toLowerCase()
        .split(/[\s,._\-/:;!?'"()[\]{}]+/)
        .filter(Boolean);
      const summaryTokens = (scopeCard.summary || '')
        .toLowerCase()
        .split(/[\s,._\-/:;!?'"()[\]{}]+/)
        .filter(Boolean);
      const skillTokens = (scopeCard.skills || []).flatMap((s) =>
        (s?.name || '')
          .toLowerCase()
          .split(/[\s,._\-/:;!?'"()[\]{}]+/)
          .filter(Boolean)
      );

      const projectTokens = new Set([...titleTokens, ...summaryTokens, ...skillTokens]);
      const matchedText = rawTerms.some((term) => projectTokens.has(term));
      if (!matchedText) return false;
    }
  }

  // 2. Skill filter (comma-separated, any match, case-insensitive)
  if (filters.skill && typeof filters.skill === 'string') {
    const reqSkills = filters.skill
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    if (reqSkills.length > 0) {
      const projectSkills = (scopeCard.skills || [])
        .map((s) => (s?.name || '').trim().toLowerCase())
        .filter(Boolean);
      const hasSkill = reqSkills.some((req) => projectSkills.includes(req));
      if (!hasSkill) return false;
    }
  }

  // 3. Effort range: effortMin (hours >= min)
  if (filters.effortMin !== undefined && filters.effortMin !== null) {
    const effort = scopeCard.effortHours;
    if (typeof effort !== 'number' || effort < filters.effortMin) {
      return false;
    }
  }

  // 4. Effort range: effortMax (hours <= max)
  if (filters.effortMax !== undefined && filters.effortMax !== null) {
    const effort = scopeCard.effortHours;
    if (typeof effort !== 'number' || effort > filters.effortMax) {
      return false;
    }
  }

  // 5. Due before filter (dueDate <= dueBefore)
  if (filters.dueBefore) {
    const projDue = scopeCard.dueDate ? new Date(scopeCard.dueDate) : null;
    if (!projDue || isNaN(projDue.getTime())) return false;
    const filterDue = new Date(filters.dueBefore);
    if (projDue.getTime() > filterDue.getTime()) {
      return false;
    }
  }

  // 6. Compensation filter (paid | volunteer)
  if (filters.comp) {
    if (scopeCard.compensation !== filters.comp) {
      return false;
    }
  }

  // 7. Green initiative flag filter (true | false)
  if (filters.green !== undefined && filters.green !== null) {
    const filterGreen =
      typeof filters.green === 'string' ? filters.green === 'true' : Boolean(filters.green);
    const projectGreen = Boolean(scopeCard.isGreen);
    if (projectGreen !== filterGreen) {
      return false;
    }
  }

  // 8. SDG tags filter (comma-separated integers 1-17, any match)
  if (filters.sdg) {
    const sdgList = (
      typeof filters.sdg === 'string'
        ? filters.sdg.split(',')
        : Array.isArray(filters.sdg)
          ? filters.sdg
          : []
    )
      .map((s) => parseInt(String(s).trim(), 10))
      .filter((n) => !isNaN(n) && n >= 1 && n <= 17);

    if (sdgList.length > 0) {
      const projectSdgs = (scopeCard.sdgTags || []).map(Number);
      const hasSdg = sdgList.some((n) => projectSdgs.includes(n));
      if (!hasSdg) return false;
    }
  }

  return true;
};

/**
 * Builds the equivalent MongoDB query filter for a saved search criteria.
 * Used for parity validation and direct DB querying.
 *
 * @param {Object} filters
 * @returns {Object} MongoDB query filter object
 */
export const buildMongoFilterFromFilters = (filters = {}) => {
  const filter = {};

  if (filters.q && typeof filters.q === 'string' && filters.q.trim()) {
    filter.$text = { $search: filters.q.trim() };
  }

  if (filters.skill && typeof filters.skill === 'string') {
    const skills = filters.skill
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (skills.length > 0) {
      filter['scopeCard.skills.name'] = { $in: skills };
    }
  }

  if (filters.effortMin !== undefined || filters.effortMax !== undefined) {
    filter['scopeCard.effortHours'] = {};
    if (filters.effortMin !== undefined && filters.effortMin !== null) {
      filter['scopeCard.effortHours'].$gte = filters.effortMin;
    }
    if (filters.effortMax !== undefined && filters.effortMax !== null) {
      filter['scopeCard.effortHours'].$lte = filters.effortMax;
    }
  }

  if (filters.dueBefore) {
    filter['scopeCard.dueDate'] = { $lte: new Date(filters.dueBefore) };
  }

  if (filters.comp) {
    filter['scopeCard.compensation'] = filters.comp;
  }

  if (filters.green !== undefined && filters.green !== null) {
    const greenBool =
      typeof filters.green === 'string' ? filters.green === 'true' : Boolean(filters.green);
    filter['scopeCard.isGreen'] = greenBool;
  }

  if (filters.sdg) {
    const sdgList = (
      typeof filters.sdg === 'string'
        ? filters.sdg.split(',')
        : Array.isArray(filters.sdg)
          ? filters.sdg
          : []
    )
      .map((s) => parseInt(String(s).trim(), 10))
      .filter((n) => !isNaN(n) && n >= 1 && n <= 17);

    if (sdgList.length > 0) {
      filter['scopeCard.sdgTags'] = { $in: sdgList };
    }
  }

  return filter;
};

export default {
  matchesFilters,
  buildMongoFilterFromFilters,
};
