import { asyncHandler } from '../utils/asyncHandler.js';
import orgService from '../services/orgService.js';
import { ok } from '../utils/response.js';

/**
 * Controller: Create organisation for requester
 * POST /api/orgs
 */
export const createOrg = asyncHandler(async (req, res) => {
  const org = await orgService.createOrganisation(req.user._id, req.body);
  return ok(res, org, 201);
});

/**
 * Controller: Get requester's organisation
 * GET /api/orgs/me
 */
export const getMyOrg = asyncHandler(async (req, res) => {
  const org = await orgService.getMyOrganisation(req.user._id);
  return ok(res, org, 200);
});

/**
 * Controller: Update requester's organisation
 * PUT /api/orgs/me
 */
export const updateMyOrg = asyncHandler(async (req, res) => {
  const org = await orgService.updateMyOrganisation(req.user._id, req.body);
  return ok(res, org, 200);
});

/**
 * Controller: List organisations with optional status filter & pagination (moderators)
 * GET /api/admin/orgs?status=
 */
export const listOrgs = asyncHandler(async (req, res) => {
  const result = await orgService.listOrganisations(req.query);
  return ok(res, result, 200);
});

/**
 * Controller: Verify or reject an organisation (moderators)
 * PATCH /api/admin/orgs/:id/verify
 */
export const verifyOrg = asyncHandler(async (req, res) => {
  const org = await orgService.verifyOrganisation(req.params.id, req.user._id, req.body);
  return ok(res, org, 200);
});

export default {
  createOrg,
  getMyOrg,
  updateMyOrg,
  listOrgs,
  verifyOrg,
};

