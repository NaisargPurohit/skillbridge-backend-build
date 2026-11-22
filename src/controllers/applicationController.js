import { asyncHandler } from '../utils/asyncHandler.js';
import * as applicationService from '../services/applicationService.js';

export const applyToProject = asyncHandler(async (req, res) => {
  const application = await applicationService.applyToProject(
    req.params.id,
    req.user,
    req.body
  );
  res.status(201).json({
    success: true,
    data: application,
  });
});

export const withdrawApplication = asyncHandler(async (req, res) => {
  const application = await applicationService.withdrawApplication(
    req.params.id,
    req.user
  );
  res.status(200).json({
    success: true,
    data: application,
  });
});

export const listProjectApplications = asyncHandler(async (req, res) => {
  const applications = await applicationService.listProjectApplications(
    req.params.id,
    req.user
  );
  res.status(200).json({
    success: true,
    data: applications,
  });
});

export const patchApplication = asyncHandler(async (req, res) => {
  const application = await applicationService.patchApplication(
    req.params.id,
    req.user,
    req.body
  );
  res.status(200).json({
    success: true,
    data: application,
  });
});

export const boostApplication = asyncHandler(async (req, res) => {
  const application = await applicationService.boostApplication(
    req.params.id,
    req.user
  );
  res.status(200).json({
    success: true,
    data: application,
  });
});

export const confirmTeamInvite = asyncHandler(async (req, res) => {
  const result = await applicationService.confirmTeamInvite(
    req.params.id,
    req.user
  );
  res.status(200).json({
    success: true,
    data: result,
  });
});

export default {
  applyToProject,
  withdrawApplication,
  listProjectApplications,
  patchApplication,
  boostApplication,
  confirmTeamInvite,
};
