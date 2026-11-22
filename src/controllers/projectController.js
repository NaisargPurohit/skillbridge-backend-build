import { asyncHandler } from '../utils/asyncHandler.js';
import projectService from '../services/projectService.js';
import projectSearchService from '../services/projectSearchService.js';
import matchQueryService from '../services/matchQueryService.js';
import { ok } from '../utils/response.js';

/**
 * Controller: Create a draft project (Requester with verified organisation)
 * POST /api/projects
 */
export const createDraft = asyncHandler(async (req, res) => {
  const project = await projectService.createDraft(req.user, req.organisation, req.body);
  return ok(res, project, 201);
});

/**
 * Controller: Update a project (Owner only)
 * PUT /api/projects/:id
 */
export const updateProject = asyncHandler(async (req, res) => {
  const project = await projectService.updateProject(
    req.params.id,
    req.user,
    req.organisation,
    req.body
  );
  return ok(res, project, 200);
});

/**
 * Controller: Publish a draft project (Owner only)
 * POST /api/projects/:id/publish
 */
export const publishProject = asyncHandler(async (req, res) => {
  const project = await projectService.publishProject(
    req.params.id,
    req.user,
    req.organisation,
    req.body
  );
  return ok(res, project, 200);
});

/**
 * Controller: Delete a draft project (Owner only)
 * DELETE /api/projects/:id
 */
export const deleteProject = asyncHandler(async (req, res) => {
  const result = await projectService.deleteProject(req.params.id, req.user, req.organisation);
  return ok(res, result, 200);
});

/**
 * Controller: Search, filter, and paginate published projects
 * GET /api/projects
 */
export const searchProjects = asyncHandler(async (req, res) => {
  const result = await projectSearchService.searchProjects(req.query, req.user);
  return ok(res, result, 200);
});

/**
 * Controller: Get project by ID
 * GET /api/projects/:id
 */
export const getProjectById = asyncHandler(async (req, res) => {
  const project = await projectService.getProjectById(req.params.id, req.user);
  return ok(res, project, 200);
});

/**
 * Controller: Get top 3 matched published projects for student
 * GET /api/projects/matches
 */
export const getProjectMatches = asyncHandler(async (req, res) => {
  const matches = await matchQueryService.getMatchesForStudent(req.user);
  return ok(res, matches, 200);
});

/**
 * Controller: Get match preview for a specific project
 * GET /api/projects/:id/match
 */
export const getProjectMatch = asyncHandler(async (req, res) => {
  const preview = await matchQueryService.getProjectMatchPreview(req.params.id, req.user);
  return ok(res, preview, 200);
});

/**
 * Controller: Get full explainable match breakdown for a project (premium)
 * GET /api/projects/:id/match/full
 */
export const getProjectMatchFull = asyncHandler(async (req, res) => {
  const full = await matchQueryService.getProjectMatchFull(req.params.id, req.user, {
    providerOverride: req.body?.providerOverride || req.query?.providerOverride || null,
  });
  return ok(res, full, 200);
});

export default {
  createDraft,
  updateProject,
  publishProject,
  deleteProject,
  getProjectById,
  searchProjects,
  getProjectMatches,
  getProjectMatch,
  getProjectMatchFull,
};
