import { MATCH_CONFIG } from '../config/match.js';

/**
 * Rounds a number to at most 2 decimal places.
 *
 * @param {number} num
 * @returns {number}
 */
const round2 = (num) => Math.round((num + Number.EPSILON) * 100) / 100;

/**
 * Formats a list of skills with levels into a string.
 *
 * @param {Array<{ name: string, studentLevel?: number, requiredLevel: number }>} skills
 * @param {boolean} includeStudentLevel
 * @returns {string}
 */
const formatSkillsList = (skills, includeStudentLevel = false) => {
  return skills
    .map((s) => {
      if (includeStudentLevel && typeof s.studentLevel === 'number') {
        return `${s.name} (level ${s.studentLevel}/${s.requiredLevel})`;
      }
      return `${s.name} (level ${s.requiredLevel})`;
    })
    .join(', ');
};

/**
 * Pure rule-based match scoring engine.
 * Computes deterministic match score (0-100) comparing a student profile
 * against project requirements across 5 weighted dimensions:
 * - Skill (0.50): required skill coverage scaled by proficiency levels
 * - Availability (0.15): weekly hours vs effort spread across remaining weeks
 * - Reliability (0.15): ratings and on-time completion or neutral 60 for new students
 * - Interest (0.10): SDG and interest overlap or neutral 50 when unset
 * - Activity (0.10): platform active days in the last 30 days
 *
 * NO network calls, NO database calls, strictly synchronous, NO demographic fields.
 *
 * @param {Object} params
 * @param {Object} [params.profile] - Student profile data
 * @param {Object} [params.project] - Project / Scope Clarity Card data
 * @param {number} [params.activeDaysLast30=0] - Active platform days in the last 30 days
 * @param {Date|string|number} [params.now] - Injectable current clock reference
 * @returns {{ total: number, components: Object, reasons: string[] }}
 */
export const scoreMatch = ({ profile = {}, project = {}, activeDaysLast30 = 0, now = null }) => {
  const currentTime = now instanceof Date ? now : (now ? new Date(now) : new Date());

  // ---------------------------------------------------------
  // 1. Skill Component (Weight: 0.50)
  // sum(weight_i * min(studentLevel_i / requiredLevel_i, 1)) / sum(weight_i) * 100
  // ---------------------------------------------------------
  const requiredSkills = project?.scopeCard?.skills || project?.skills || [];
  const studentSkills = profile?.skills || [];

  const studentSkillsMap = new Map();
  for (const s of studentSkills) {
    if (s && s.name) {
      studentSkillsMap.set(String(s.name).trim().toLowerCase(), Number(s.level) || 0);
    }
  }

  const matched = [];
  const missing = [];
  let totalSkillWeight = 0;
  let weightedSkillSum = 0;

  for (const req of requiredSkills) {
    if (!req || !req.name) continue;
    const reqName = String(req.name).trim();
    const normalizedName = reqName.toLowerCase();
    const reqLevel = Math.max(1, Number(req.level) || 1);
    const weight = Number(req.weight) > 0 ? Number(req.weight) : 1;

    totalSkillWeight += weight;

    const studentLevel = studentSkillsMap.get(normalizedName) || 0;
    if (studentLevel > 0) {
      const ratio = Math.min(studentLevel / reqLevel, 1);
      weightedSkillSum += weight * ratio;
      matched.push({
        name: reqName,
        studentLevel,
        requiredLevel: reqLevel,
        weight,
      });
    } else {
      missing.push({
        name: reqName,
        requiredLevel: reqLevel,
        studentLevel: 0,
        weight,
      });
    }
  }

  let rawSkillScore = 0;
  if (totalSkillWeight > 0) {
    rawSkillScore = (weightedSkillSum / totalSkillWeight) * 100;
  }
  const skillScore = Math.min(100, Math.max(0, rawSkillScore));

  let skillReason = '';
  if (requiredSkills.length === 0) {
    skillReason = 'No specific skills required for this project';
  } else if (missing.length === 0) {
    skillReason = `Matched all required skills: ${formatSkillsList(matched, true)}`;
  } else if (matched.length === 0) {
    skillReason = `Missing all required skills: ${formatSkillsList(missing, false)}`;
  } else {
    skillReason = `Matched ${formatSkillsList(matched, true)}; missing ${formatSkillsList(missing, false)}`;
  }

  // ---------------------------------------------------------
  // 2. Availability Component (Weight: 0.15)
  // 100 when weeklyHours covers effortHours spread over weeks remaining, otherwise proportional
  // ---------------------------------------------------------
  const weeklyHours = Math.max(0, Number(profile?.weeklyHours) || 0);
  const effortHours = Math.max(0, Number(project?.scopeCard?.effortHours ?? project?.effortHours) || 0);
  const rawDueDate = project?.scopeCard?.dueDate ?? project?.dueDate;

  let availScore = 100;
  let weeksRemaining = 1;
  let requiredWeeklyHours = effortHours;
  let pastDue = false;
  let availReason = '';

  if (rawDueDate) {
    const dueDate = rawDueDate instanceof Date ? rawDueDate : new Date(rawDueDate);
    const diffMs = dueDate.getTime() - currentTime.getTime();

    if (diffMs <= 0) {
      availScore = 0;
      pastDue = true;
      weeksRemaining = 0;
      requiredWeeklyHours = 0;
      availReason = `Task deadline has already passed (${dueDate.toISOString().slice(0, 10)})`;
    } else {
      const diffWeeks = diffMs / (7 * 24 * 60 * 60 * 1000);
      weeksRemaining = Math.max(1, diffWeeks);
      requiredWeeklyHours = effortHours > 0 ? effortHours / weeksRemaining : 0;

      if (requiredWeeklyHours <= 0) {
        availScore = 100;
      } else if (weeklyHours >= requiredWeeklyHours) {
        availScore = 100;
      } else {
        availScore = (weeklyHours / requiredWeeklyHours) * 100;
      }
    }
  } else {
    weeksRemaining = 1;
    requiredWeeklyHours = effortHours;
    if (requiredWeeklyHours <= 0 || weeklyHours >= requiredWeeklyHours) {
      availScore = 100;
    } else {
      availScore = (weeklyHours / requiredWeeklyHours) * 100;
    }
  }

  availScore = Math.min(100, Math.max(0, availScore));

  if (!availReason) {
    const weeksLabel = `${round2(weeksRemaining)} week${round2(weeksRemaining) === 1 ? '' : 's'}`;
    if (availScore >= 100) {
      availReason = `Available hours (${weeklyHours}h/week) fully cover effort (${effortHours}h over ${weeksLabel})`;
    } else {
      availReason = `Available hours (${weeklyHours}h/week) partially cover effort (${effortHours}h needed over ${weeksLabel}, ~${round2(requiredWeeklyHours)}h/week)`;
    }
  }

  // ---------------------------------------------------------
  // 3. Reliability Component (Weight: 0.15)
  // average rating scaled to 100 combined with onTimeRate, or neutral 60 for new students (< 3 ratings)
  // ---------------------------------------------------------
  const ratingCount = Math.max(0, Number(profile?.ratingCount) || 0);
  const ratingAvg = Math.max(0, Math.min(5, Number(profile?.ratingAvg) || 0));
  const onTimeRate = Math.max(0, Math.min(100, Number(profile?.onTimeRate) || 0));

  let relScore = MATCH_CONFIG.neutralReliability;
  let isNewStudent = true;
  let relReason = '';

  if (ratingCount < MATCH_CONFIG.minRatingsForReliability) {
    relScore = MATCH_CONFIG.neutralReliability;
    isNewStudent = true;
    relReason = `Neutral reliability score of ${relScore}% for student with fewer than ${MATCH_CONFIG.minRatingsForReliability} ratings`;
  } else {
    isNewStudent = false;
    const ratingScaled = (ratingAvg / 5) * 100;
    relScore = (ratingScaled + onTimeRate) / 2;
    relReason = `Reliability score of ${Math.round(relScore)}% based on ${ratingAvg.toFixed(1)}/5 rating and ${Math.round(onTimeRate)}% on-time completion`;
  }

  relScore = Math.min(100, Math.max(0, relScore));

  // ---------------------------------------------------------
  // 4. Interest Component (Weight: 0.10)
  // overlap between profile.sdgInterests or interests and project's sdgTags and skills (neutral 50 when unset)
  // ---------------------------------------------------------
  const studentSdgs = Array.isArray(profile?.sdgInterests) ? profile.sdgInterests : [];
  const studentInterests = Array.isArray(profile?.interests) ? profile.interests : [];
  const studentHasInterests = studentSdgs.length > 0 || studentInterests.length > 0;

  const projectSdgs = Array.isArray(project?.scopeCard?.sdgTags)
    ? project.scopeCard.sdgTags
    : (Array.isArray(project?.sdgTags) ? project.sdgTags : []);
  const projectSkillItems = project?.scopeCard?.skills || project?.skills || [];
  const projectSkillNames = projectSkillItems.map((s) => String(s.name || s).toLowerCase().trim());

  let interestScore = MATCH_CONFIG.neutralInterest;
  let matchedSdgs = [];
  let matchedSkills = [];
  let interestReason = '';

  if (!studentHasInterests) {
    interestScore = MATCH_CONFIG.neutralInterest;
    interestReason = 'Neutral interest score of 50% as no interests or SDG preferences were set';
  } else {
    const studentSdgSet = new Set(studentSdgs.map(Number));
    const studentInterestSet = new Set(studentInterests.map((i) => String(i).toLowerCase().trim()));

    matchedSdgs = projectSdgs.filter(
      (sdg) =>
        studentSdgSet.has(Number(sdg)) ||
        studentInterestSet.has(String(sdg)) ||
        studentInterestSet.has(`sdg${sdg}`) ||
        studentInterestSet.has(`sdg-${sdg}`)
    );

    matchedSkills = projectSkillNames.filter(
      (skill) =>
        studentInterestSet.has(skill) ||
        [...studentInterestSet].some((int) => skill.includes(int) || int.includes(skill))
    );

    const totalProjectTargets = projectSdgs.length + projectSkillNames.length;
    if (totalProjectTargets === 0) {
      interestScore = 0;
      interestReason = 'No project topics or SDG tags to match interests against';
    } else {
      const matchCount = matchedSdgs.length + matchedSkills.length;
      interestScore = (matchCount / totalProjectTargets) * 100;

      if (interestScore >= 100) {
        interestReason = 'Strong alignment with project topics and SDG focus areas';
      } else if (matchCount > 0) {
        interestReason = `Aligned on ${matchCount} project interest/SDG area${matchCount === 1 ? '' : 's'}`;
      } else {
        interestReason = 'No direct overlap with stated interests or SDG preferences';
      }
    }
  }

  interestScore = Math.min(100, Math.max(0, interestScore));

  // ---------------------------------------------------------
  // 5. Activity Component (Weight: 0.10)
  // activeDaysLast30 / 30 * 100
  // ---------------------------------------------------------
  const days = typeof activeDaysLast30 === 'number'
    ? Math.min(MATCH_CONFIG.maxActivityDays, Math.max(0, activeDaysLast30))
    : 0;
  let actScore = (days / MATCH_CONFIG.maxActivityDays) * 100;
  actScore = Math.min(100, Math.max(0, actScore));

  const actReason =
    days > 0
      ? `Active on ${days} of the last 30 days (${Math.round(actScore)}%)`
      : 'No activity recorded on the platform in the last 30 days';

  // ---------------------------------------------------------
  // Components Assembly & Weighted Total (Integer 0-100)
  // ---------------------------------------------------------
  const components = {
    skill: {
      score: round2(skillScore),
      weight: MATCH_CONFIG.weights.skill,
      details: {
        matched,
        missing,
      },
    },
    availability: {
      score: round2(availScore),
      weight: MATCH_CONFIG.weights.availability,
      details: {
        weeklyHours,
        effortHours,
        weeksRemaining: round2(weeksRemaining),
        requiredWeeklyHours: round2(requiredWeeklyHours),
        pastDue,
      },
    },
    reliability: {
      score: round2(relScore),
      weight: MATCH_CONFIG.weights.reliability,
      details: {
        ratingAvg,
        ratingCount,
        onTimeRate,
        isNewStudent,
      },
    },
    interest: {
      score: round2(interestScore),
      weight: MATCH_CONFIG.weights.interest,
      details: {
        matchedSdgs,
        matchedSkills,
        studentHasInterests,
      },
    },
    activity: {
      score: round2(actScore),
      weight: MATCH_CONFIG.weights.activity,
      details: {
        activeDaysLast30: days,
      },
    },
  };

  const weightedSum =
    components.skill.score * components.skill.weight +
    components.availability.score * components.availability.weight +
    components.reliability.score * components.reliability.weight +
    components.interest.score * components.interest.weight +
    components.activity.score * components.activity.weight;

  const total = Math.max(0, Math.min(100, Math.round(weightedSum)));

  // ---------------------------------------------------------
  // Impact Sorting for Reasons
  // Impact represents how strongly a dimension influences the match.
  // We sort reasons by impact descending so reasons[0] is the primary driver.
  // ---------------------------------------------------------
  const impactEntries = [
    {
      name: 'skill',
      reason: skillReason,
      impact:
        requiredSkills.length > 0
          ? components.skill.weight *
            (components.skill.score >= 50 ? components.skill.score : 100 - components.skill.score)
          : 0,
    },
    {
      name: 'availability',
      reason: availReason,
      impact:
        components.availability.weight *
        (components.availability.score >= 50
          ? components.availability.score
          : 100 - components.availability.score),
    },
    {
      name: 'reliability',
      reason: relReason,
      impact:
        components.reliability.weight *
        (components.reliability.score >= 50
          ? components.reliability.score
          : 100 - components.reliability.score),
    },
    {
      name: 'interest',
      reason: interestReason,
      impact:
        components.interest.weight *
        (components.interest.score >= 50
          ? components.interest.score
          : 100 - components.interest.score),
    },
    {
      name: 'activity',
      reason: actReason,
      impact:
        components.activity.weight *
        (components.activity.score >= 50
          ? components.activity.score
          : 100 - components.activity.score),
    },
  ];

  impactEntries.sort((a, b) => b.impact - a.impact);
  const reasons = impactEntries.map((e) => e.reason);

  return {
    total,
    components,
    reasons,
  };
};

/**
 * Returns match preview: total score and the single most impactful reason.
 *
 * @param {Object} result - Result from scoreMatch
 * @returns {{ total: number, reason: string }}
 */
export const toPreview = (result) => {
  return {
    total: result?.total ?? 0,
    reason: result?.reasons && result.reasons.length > 0 ? result.reasons[0] : '',
  };
};

/**
 * Returns the full match breakdown.
 *
 * @param {Object} result - Result from scoreMatch
 * @returns {{ total: number, components: Object, reasons: string[] }}
 */
export const toFull = (result) => {
  return {
    total: result?.total ?? 0,
    components: result?.components ?? {},
    reasons: result?.reasons ?? [],
  };
};

export default {
  scoreMatch,
  toPreview,
  toFull,
};

