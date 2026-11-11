import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/errors.js';
import { build, getPassport, generatePassportPdf } from '../services/passportService.js';

/**
 * Controller: Get the authenticated student's own impact passport.
 * Route: GET /api/passport/me
 */
export const getMyPassport = asyncHandler(async (req, res) => {
  if (req.user.role !== 'student') {
    throw new AppError(403, 'FORBIDDEN', 'Only students have an impact passport');
  }

  const passport = await build(req.user._id);

  res.status(200).json({
    success: true,
    data: passport,
  });
});

/**
 * Controller: Get the authenticated student's own impact passport PDF.
 * Route: GET /api/passport/me/pdf
 */
export const getMyPassportPdf = asyncHandler(async (req, res) => {
  if (req.user.role !== 'student') {
    throw new AppError(403, 'FORBIDDEN', 'Only students have an impact passport');
  }

  const passport = await build(req.user._id);
  const pdfBuffer = await generatePassportPdf(passport);

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="passport-${req.user._id}.pdf"`);
  res.setHeader('Content-Length', pdfBuffer.length);
  return res.status(200).send(pdfBuffer);
});

/**
 * Controller: Get a student's public impact passport by user ID.
 * Returns 404 unless passportVisible is true or caller is owner or moderator.
 * Hidden profiles never produce a public passport.
 * Route: GET /api/passport/:userId
 */
export const getPassportByUserId = asyncHandler(async (req, res) => {
  const { userId } = req.params;
  const passport = await getPassport(userId, req.user);

  res.status(200).json({
    success: true,
    data: passport,
  });
});

/**
 * Controller: Download or view a student's impact passport as a single-page PDF.
 * Enforces the same access rules as GET /api/passport/:userId.
 * Route: GET /api/passport/:userId/pdf
 */
export const getPassportPdf = asyncHandler(async (req, res) => {
  const { userId } = req.params;
  const passport = await getPassport(userId, req.user);
  const pdfBuffer = await generatePassportPdf(passport);

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="passport-${userId}.pdf"`);
  res.setHeader('Content-Length', pdfBuffer.length);
  return res.status(200).send(pdfBuffer);
});

