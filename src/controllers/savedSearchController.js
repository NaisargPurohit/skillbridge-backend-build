import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import * as savedSearchService from '../services/savedSearchService.js';

/**
 * POST /api/saved-searches
 */
export const create = asyncHandler(async (req, res) => {
  const result = await savedSearchService.createSavedSearch(req.user._id, req.body);
  return ok(res, result, 201);
});

/**
 * GET /api/saved-searches
 */
export const list = asyncHandler(async (req, res) => {
  const result = await savedSearchService.listSavedSearches(req.user._id);
  return ok(res, result);
});

/**
 * PATCH /api/saved-searches/:id
 */
export const update = asyncHandler(async (req, res) => {
  const result = await savedSearchService.updateSavedSearch(
    req.params.id,
    req.user._id,
    req.body
  );
  return ok(res, result);
});

/**
 * DELETE /api/saved-searches/:id
 */
export const remove = asyncHandler(async (req, res) => {
  const result = await savedSearchService.deleteSavedSearch(req.params.id, req.user._id);
  return ok(res, result);
});

export default {
  create,
  list,
  update,
  remove,
};
