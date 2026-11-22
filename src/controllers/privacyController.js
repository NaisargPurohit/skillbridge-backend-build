import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import { RETENTION } from '../config/retention.js';

/**
 * Controller: Get public privacy disclosures for requesters and students.
 * GET /api/privacy/disclosures
 */
export const getDisclosures = asyncHandler(async (req, res) => {
  return ok(res, {
    disclosure:
      'When you view a student profile on SkillBridge as a verified requester, your verified organisation name is visible to that student in their profile view insights. Individual accounts and personal names are never revealed. Profile view records are retained for 30 days before automatic deletion.',
    text:
      'When you view a student profile on SkillBridge as a verified requester, your verified organisation name is visible to that student in their profile view insights. Individual accounts and personal names are never revealed. Profile view records are retained for 30 days before automatic deletion.',
    retentionDays: RETENTION.PROFILE_VIEWS_DAYS,
    granularity: 'organisation',
    profileViews: {
      disclosure:
        'When you view a student profile on SkillBridge as a verified requester, your verified organisation name is visible to that student in their profile view insights. Individual accounts and personal names are never revealed. Profile view records are retained for 30 days before automatic deletion.',
      retentionDays: RETENTION.PROFILE_VIEWS_DAYS,
      granularity: 'organisation',
    },
  });
});

export default {
  getDisclosures,
};

