import { asyncHandler } from '../utils/asyncHandler.js';
import authService from '../services/authService.js';
import { getAuthCookieOptions } from '../utils/cookies.js';
import { ok } from '../utils/response.js';

/**
 * Controller: Register a new student or requester
 * POST /api/auth/register
 */
export const register = asyncHandler(async (req, res) => {
  const { user, token } = await authService.register(req.body);

  // Set auth cookie
  const cookieOptions = getAuthCookieOptions();
  res.cookie('token', token, cookieOptions);

  return ok(res, { user, token }, 201);
});

/**
 * Controller: Authenticate with email and password
 * POST /api/auth/login
 */
export const login = asyncHandler(async (req, res) => {
  const { user, token } = await authService.login(req.body);

  // Set auth cookie
  const cookieOptions = getAuthCookieOptions();
  res.cookie('token', token, cookieOptions);

  return ok(res, { user, token }, 200);
});

/**
 * Controller: Authenticate or register with Google ID token
 * POST /api/auth/google
 */
export const googleAuth = asyncHandler(async (req, res) => {
  const { user, token, isNewUser } = await authService.googleAuth(req.body);

  // Set auth cookie
  const cookieOptions = getAuthCookieOptions();
  res.cookie('token', token, cookieOptions);

  return ok(res, { user, token }, isNewUser ? 201 : 200);
});

/**
 * Controller: Logout and clear JWT cookie
 * POST /api/auth/logout
 */
export const logout = asyncHandler(async (req, res) => {
  const cookieOptions = getAuthCookieOptions({ maxAge: 0 });
  res.clearCookie('token', cookieOptions);

  return ok(res, { message: 'Logged out successfully' }, 200);
});

/**
 * Controller: Get current authenticated user profile
 * GET /api/me
 */
export const getMe = asyncHandler(async (req, res) => {
  const user = await authService.getMe(req.user._id);
  return ok(res, user, 200);
});

/**
 * Controller: Request password reset link
 * POST /api/auth/forgot-password
 */
export const forgotPassword = asyncHandler(async (req, res) => {
  const result = await authService.forgotPassword(req.body);
  return ok(res, result, 202);
});

/**
 * Controller: Reset password with token
 * POST /api/auth/reset-password
 */
export const resetPassword = asyncHandler(async (req, res) => {
  const result = await authService.resetPassword(req.body);
  return ok(res, result, 200);
});

export default {
  register,
  login,
  googleAuth,
  logout,
  getMe,
  forgotPassword,
  resetPassword,
};
