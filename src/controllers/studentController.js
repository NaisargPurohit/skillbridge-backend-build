import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/response.js';
import * as studentService from '../services/studentService.js';

/**
 * Controller: Search skills vocabulary
 * GET /api/skills?q=&category=
 */
export const getSkills = asyncHandler(async (req, res) => {
  const skills = studentService.getSkills(req.query);
  return ok(res, skills);
});

/**
 * Controller: Get current authenticated student's profile
 * GET /api/students/me
 */
export const getMyProfile = asyncHandler(async (req, res) => {
  const profile = await studentService.getMyProfile(req.user._id);
  return ok(res, profile);
});

/**
 * Controller: Update current authenticated student's profile
 * PUT /api/students/me
 */
export const updateMyProfile = asyncHandler(async (req, res) => {
  const profile = await studentService.updateMyProfile(req.user._id, req.body);
  return ok(res, profile);
});

/**
 * Controller: Update student visibility preferences
 * PATCH /api/students/me/visibility
 */
export const updateMyVisibility = asyncHandler(async (req, res) => {
  const result = await studentService.updateVisibility(req.user._id, req.body);
  return ok(res, result);
});

/**
 * Controller: Get public student profile view
 * GET /api/students/:id
 */
export const getStudentById = asyncHandler(async (req, res) => {
  const source = req.query?.source || 'direct';
  const profile = await studentService.getStudentProfileById(req.params.id, req.user, source);
  return ok(res, profile);
});

export default {
  getSkills,
  getMyProfile,
  updateMyProfile,
  updateMyVisibility,
  getStudentById,
};
