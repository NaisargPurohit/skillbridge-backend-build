import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import { RETENTION } from '../config/retention.js';
import { privacyService } from '../services/privacyService.js';
import { getAuthCookieOptions } from '../utils/cookies.js';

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

/**
 * Controller: Get public retention numbers and plain language policies.
 * GET /api/privacy/retention
 */
export const getRetention = asyncHandler(async (req, res) => {
  const data = privacyService.getRetentionPolicy();
  return ok(res, data);
});

/**
 * Controller: Export caller's personal data.
 * GET /api/privacy/export
 */
export const exportData = asyncHandler(async (req, res) => {
  const data = await privacyService.exportUserData(req.user.id);
  return ok(res, data);
});

/**
 * Controller: Permanently delete and anonymise caller's account.
 * POST /api/privacy/delete-account
 */
export const deleteUserAccount = asyncHandler(async (req, res) => {
  const result = await privacyService.deleteAccount(
    req.user.id,
    req.body.password,
    req.body.confirm
  );

  // Clear authentication cookies
  const cookieOptions = getAuthCookieOptions({ maxAge: 0 });
  res.clearCookie('token', cookieOptions);
  res.clearCookie('token');

  return ok(res, result);
});

export default {
  getDisclosures,
  getRetention,
  exportData,
  deleteUserAccount,
};
