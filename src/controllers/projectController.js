import { asyncHandler } from '../utils/asyncHandler.js';
import projectService from '../services/projectService.js';
import projectSearchService from '../services/projectSearchService.js';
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

export default {
  createDraft,
  updateProject,
  publishProject,
  deleteProject,
  getProjectById,
  searchProjects,
};
