import mongoose from 'mongoose';
import { Application } from '../models/Application.js';
import { BoostUsage } from '../models/BoostUsage.js';
import { Project } from '../models/Project.js';
import { User } from '../models/User.js';
import { StudentProfile } from '../models/StudentProfile.js';
import { Organisation } from '../models/Organisation.js';
import { transitionTable } from './projectStateMachine.js';
import { buildVisibilityFilter } from './visibility.js';
import { runGuards } from './applyGuards.js';
import { isPremium } from './premiumService.js';
import { spend } from './ledgerService.js';
import { ECONOMY } from '../config/economy.js';
import { AppError } from '../utils/errors.js';
import { emit, EVENTS } from '../utils/events.js';
import { now, istWeekKey } from '../utils/time.js';

/**
 * Creates an application for a student on a published project.
 *
 * @param {string} projectId
 * @param {Object} user - Authenticated student user
 * @param {Object} data - Application body { note, teamMembers }
 * @returns {Promise<import('../models/Application.js').Application>}
 */
export const applyToProject = async (projectId, user, data = {}) => {
  if (user.role !== 'student') {
    throw new AppError(403, 'FORBIDDEN', 'Only students can apply to projects');
  }

  // Check student profile exists
  const profile = await StudentProfile.findOne({ userId: user._id });
  if (!profile) {
    throw new AppError(400, 'PROFILE_REQUIRED', 'Student profile must be created before applying to projects');
  }

  // Check project existence and visibility
  const project = await Project.findById(projectId);
  if (!project || project.removed) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  if (project.status !== 'Published') {
    throw new AppError(400, 'PROJECT_NOT_PUBLISHED', `Cannot apply to project with status '${project.status}'`);
  }

  const visibilityQuery = {
    _id: projectId,
    ...buildVisibilityFilter(user, now()),
  };
  const isVisible = await Project.findOne(visibilityQuery);
  if (!isVisible) {
    if (project.visibleToAllAt && new Date(project.visibleToAllAt) > now()) {
      throw new AppError(403, 'NOT_YET_VISIBLE', 'Task is in early access window for premium users');
    }
    throw new AppError(403, 'PROJECT_NOT_VISIBLE', 'Project is not visible to the student');
  }

  // Check dueDate in the future
  if (project.scopeCard?.dueDate && new Date(project.scopeCard.dueDate) <= now()) {
    throw new AppError(400, 'PROJECT_EXPIRED', 'Project due date has already passed');
  }

  // Check student is not the owner
  if (project.createdBy.toString() === user._id.toString()) {
    throw new AppError(403, 'FORBIDDEN', 'Cannot apply to your own project');
  }

  // Pre-check duplicate application
  const existingApp = await Application.findOne({
    projectId: project._id,
    studentId: user._id,
  });
  if (existingApp) {
    throw new AppError(409, 'ALREADY_APPLIED', 'You have already applied to this project');
  }

  // Client cannot set status, boosted, or stakeCoins
  const applicationId = new mongoose.Types.ObjectId();
  const applicationData = {
    _id: applicationId,
    projectId: project._id,
    studentId: user._id,
    note: (data.note || '').trim(),
    teamMembers: Array.isArray(data.teamMembers) ? data.teamMembers : [],
    status: 'applied',
    boosted: false,
    stakeCoins: 0,
  };

  const session = await mongoose.startSession();
  let application;

  try {
    await session.withTransaction(async () => {
      const existingInTx = await Application.findOne({
        projectId: project._id,
        studentId: user._id,
      }).session(session);

      if (existingInTx) {
        throw new AppError(409, 'ALREADY_APPLIED', 'You have already applied to this project');
      }

      // Run all registered guards in sequence
      await runGuards({ project, student: user, application: applicationData, session });

      try {
        const [created] = await Application.create([applicationData], { session });
        application = created;
      } catch (err) {
        if (err.code === 11000) {
          throw new AppError(409, 'ALREADY_APPLIED', 'You have already applied to this project');
        }
        throw err;
      }
    });
  } finally {
    await session.endSession();
  }

  emit(EVENTS.APPLICATION_CREATED, {
    applicationId: application._id.toString(),
    projectId: project._id.toString(),
    studentId: user._id.toString(),
    application,
  });

  return application;
};

/**
 * Withdraws an application by the applicant student.
 * Only while status is 'applied'.
 *
 * @param {string} applicationId
 * @param {Object} user - Authenticated user
 * @returns {Promise<import('../models/Application.js').Application>}
 */
export const withdrawApplication = async (applicationId, user) => {
  const application = await Application.findById(applicationId);
  if (!application) {
    throw new AppError(404, 'APPLICATION_NOT_FOUND', 'Application not found');
  }

  if (application.studentId.toString() !== user._id.toString()) {
    throw new AppError(403, 'FORBIDDEN', 'Only the applicant can withdraw this application');
  }

  // After selection a student cannot withdraw from a paid task (409 WITHDRAW_BLOCKED) and must contact the requester
  if (application.status === 'selected' && application.stakeCoins > 0) {
    throw new AppError(
      409,
      'WITHDRAW_BLOCKED',
      'Cannot withdraw from a paid task after selection. Please contact the requester.'
    );
  }

  if (application.status !== 'applied') {
    throw new AppError(
      400,
      'CANNOT_WITHDRAW',
      `Cannot withdraw application with status '${application.status}'`
    );
  }

  const updated = await Application.findOneAndUpdate(
    { _id: application._id, status: 'applied', studentId: user._id },
    { $set: { status: 'withdrawn' } },
    { new: true }
  );

  if (!updated) {
    throw new AppError(400, 'CANNOT_WITHDRAW', 'Application could not be withdrawn');
  }

  emit(EVENTS.APPLICATION_WITHDRAWN, {
    applicationId: updated._id.toString(),
    projectId: updated.projectId.toString(),
    studentId: updated.studentId.toString(),
  });

  return updated;
};

/**
 * Lists applications for a project. Requester owner only.
 * Returns applicants with name, skills summary, note, boosted.
 * Sorted boosted first, then oldest first.
 *
 * @param {string} projectId
 * @param {Object} user - Authenticated requester user
 * @returns {Promise<Array<Object>>}
 */
export const listProjectApplications = async (projectId, user) => {
  const project = await Project.findById(projectId);
  if (!project) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  // Owner check by organisation
  const org = await Organisation.findOne({ ownerId: user._id });
  if (!org || project.orgId.toString() !== org._id.toString()) {
    throw new AppError(403, 'FORBIDDEN', 'You do not own this project');
  }

  const applications = await Application.find({ projectId: project._id })
    .sort({ boosted: -1, createdAt: 1 })
    .lean();

  if (applications.length === 0) {
    return [];
  }

  const studentIds = applications.map((app) => app.studentId);
  const [users, profiles] = await Promise.all([
    User.find({ _id: { $in: studentIds } }).select('name email college').lean(),
    StudentProfile.find({ userId: { $in: studentIds } }).select('userId skills').lean(),
  ]);

  const userMap = new Map(users.map((u) => [u._id.toString(), u]));
  const profileMap = new Map(profiles.map((p) => [p.userId.toString(), p]));

  return applications.map((app) => {
    const u = userMap.get(app.studentId.toString());
    const p = profileMap.get(app.studentId.toString());
    return {
      id: app._id.toString(),
      projectId: app.projectId.toString(),
      studentId: app.studentId.toString(),
      name: u?.name || '',
      skills: p?.skills || [],
      note: app.note || '',
      boosted: Boolean(app.boosted),
      status: app.status,
      stakeCoins: app.stakeCoins || 0,
      teamMembers: app.teamMembers || [],
      createdAt: app.createdAt,
      applicant: {
        id: u?._id?.toString(),
        name: u?.name || '',
        skills: p?.skills || [],
      },
    };
  });
};

/**
 * Handles patching an application: 'select' or 'reject'.
 * SELECT is atomic and executed in a MongoDB transaction.
 *
 * @param {string} applicationId
 * @param {Object} user - Authenticated requester user
 * @param {Object} body - { action: 'select' | 'reject' }
 * @returns {Promise<import('../models/Application.js').Application>}
 */
export const patchApplication = async (applicationId, user, { action }) => {
  const application = await Application.findById(applicationId);
  if (!application) {
    throw new AppError(404, 'APPLICATION_NOT_FOUND', 'Application not found');
  }

  const project = await Project.findById(application.projectId);
  if (!project) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  const org = await Organisation.findOne({ ownerId: user._id });
  if (!org || project.orgId.toString() !== org._id.toString()) {
    throw new AppError(403, 'FORBIDDEN', 'You do not own this project');
  }

  if (action === 'reject') {
    if (application.status !== 'applied') {
      throw new AppError(
        400,
        'CANNOT_REJECT_APPLICATION',
        `Cannot reject application with status '${application.status}'`
      );
    }

    const updated = await Application.findOneAndUpdate(
      { _id: application._id, status: 'applied' },
      { $set: { status: 'rejected' } },
      { new: true }
    );

    if (!updated) {
      throw new AppError(400, 'CANNOT_REJECT_APPLICATION', 'Application could not be rejected');
    }

    emit(EVENTS.APPLICATION_REJECTED, {
      applicationId: updated._id.toString(),
      projectId: project._id.toString(),
      studentId: updated.studentId.toString(),
    });

    return updated;
  }

  if (action === 'select') {
    // Check state machine table
    const allowed = transitionTable.Published || [];
    if (!allowed.includes('Assigned')) {
      throw new AppError(409, 'ILLEGAL_TRANSITION', 'Illegal transition from Published to Assigned');
    }

    if (project.status !== 'Published') {
      throw new AppError(
        409,
        'TASK_ALREADY_ASSIGNED',
        'Task is not in Published status or has already been assigned'
      );
    }

    if (application.status !== 'applied') {
      throw new AppError(
        400,
        'CANNOT_SELECT_APPLICATION',
        `Cannot select application with status '${application.status}'`
      );
    }

    let selectedApp = null;
    let rejectedApps = [];
    let assignedProject = null;

    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        // Re-check application within session
        const currentApp = await Application.findById(applicationId).session(session);
        if (!currentApp) {
          throw new AppError(404, 'APPLICATION_NOT_FOUND', 'Application not found');
        }

        // Re-check project status within session
        const currentProj = await Project.findById(currentApp.projectId).session(session);
        if (!currentProj || currentProj.status !== 'Published') {
          throw new AppError(
            409,
            'TASK_ALREADY_ASSIGNED',
            'Task is not in Published status or has already been assigned'
          );
        }

        if (currentApp.status !== 'applied') {
          throw new AppError(
            400,
            'CANNOT_SELECT_APPLICATION',
            `Cannot select application with status '${currentApp.status}'`
          );
        }

        // Conditional atomic findOneAndUpdate on {_id, status: 'Published'}
        const assignedTime = now();
        const updatedProject = await Project.findOneAndUpdate(
          { _id: currentApp.projectId, status: 'Published' },
          {
            $set: {
              status: 'Assigned',
              assignedTo: currentApp.studentId,
              assignedAt: assignedTime,
            },
          },
          { new: true, session }
        );

        if (!updatedProject) {
          throw new AppError(
            409,
            'TASK_ALREADY_ASSIGNED',
            'Task is not in Published status or has already been assigned'
          );
        }

        currentApp.status = 'selected';
        await currentApp.save({ session });
        selectedApp = currentApp;
        assignedProject = updatedProject;

        // Find and reject all other applied applications for this project
        const otherApps = await Application.find({
          projectId: currentApp.projectId,
          _id: { $ne: currentApp._id },
          status: 'applied',
        }).session(session);

        if (otherApps.length > 0) {
          await Application.updateMany(
            {
              projectId: currentApp.projectId,
              _id: { $ne: currentApp._id },
              status: 'applied',
            },
            {
              $set: { status: 'rejected' },
            },
            { session }
          );
        }

        rejectedApps = otherApps;
      });
    } finally {
      await session.endSession();
    }

    // Emit events after successful transaction commit
    emit(EVENTS.APPLICATION_SELECTED, {
      applicationId: selectedApp._id.toString(),
      projectId: assignedProject._id.toString(),
      studentId: selectedApp.studentId.toString(),
      application: selectedApp,
    });

    emit(EVENTS.PROJECT_ASSIGNED, {
      projectId: assignedProject._id.toString(),
      assignedTo: assignedProject.assignedTo.toString(),
      assignedAt: assignedProject.assignedAt,
      applicationId: selectedApp._id.toString(),
    });

    for (const rej of rejectedApps) {
      emit(EVENTS.APPLICATION_REJECTED, {
        applicationId: rej._id.toString(),
        projectId: assignedProject._id.toString(),
        studentId: rej.studentId.toString(),
      });
    }

    return selectedApp;
  }
};

/**
 * Boosts an application for a student.
 * Charge and boost in one transaction. Premium pass holders boost for free.
 * Only one boost per user per week (IST week).
 *
 * @param {string} applicationId
 * @param {Object} user - Authenticated user
 * @param {Date|string|number} [clock=null]
 * @returns {Promise<import('../models/Application.js').Application>}
 */
export const boostApplication = async (applicationId, user, clock = null) => {
  const application = await Application.findById(applicationId);
  if (!application) {
    throw new AppError(404, 'APPLICATION_NOT_FOUND', 'Application not found');
  }

  if (application.studentId.toString() !== user._id.toString()) {
    throw new AppError(403, 'FORBIDDEN', 'Only the applicant can boost this application');
  }

  if (application.status !== 'applied') {
    throw new AppError(
      400,
      'APPLICATION_NOT_APPLIED',
      `Cannot boost application with status '${application.status}'`
    );
  }

  if (application.boosted) {
    throw new AppError(400, 'ALREADY_BOOSTED', 'Application is already boosted');
  }

  const project = await Project.findById(application.projectId);
  if (!project || project.removed) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  if (project.status !== 'Published') {
    throw new AppError(
      400,
      'PROJECT_NOT_PUBLISHED',
      `Cannot boost application for project with status '${project.status}'`
    );
  }

  const currentTime = clock ? new Date(clock) : now();
  const weekKey = istWeekKey(currentTime);

  const existingBoost = await BoostUsage.findOne({ userId: user._id, weekKey });
  if (existingBoost) {
    throw new AppError(409, 'BOOST_LIMIT', 'Only one boost per user per week');
  }

  const freshUser = await User.findById(user._id);
  const userIsPremium = isPremium(freshUser, currentTime);

  const session = await mongoose.startSession();
  let updatedApplication;

  try {
    await session.withTransaction(async () => {
      const existingInTx = await BoostUsage.findOne({ userId: user._id, weekKey }).session(session);
      if (existingInTx) {
        throw new AppError(409, 'BOOST_LIMIT', 'Only one boost per user per week');
      }

      if (!userIsPremium) {
        await spend(
          user._id,
          ECONOMY.APPLICATION_BOOST_COST,
          'app_boost',
          application._id.toString(),
          { applicationId: application._id.toString(), weekKey },
          { session }
        );
      }

      await BoostUsage.create(
        [
          {
            userId: user._id,
            weekKey,
            applicationId: application._id,
            createdAt: currentTime,
          },
        ],
        { session }
      );

      updatedApplication = await Application.findByIdAndUpdate(
        application._id,
        { $set: { boosted: true } },
        { new: true, session }
      );
    });
  } catch (err) {
    if (err.code === 11000 || err.message?.includes('E11000')) {
      throw new AppError(409, 'BOOST_LIMIT', 'Only one boost per user per week');
    }
    throw err;
  } finally {
    await session.endSession();
  }

  return updatedApplication;
};

export default {
  applyToProject,
  withdrawApplication,
  listProjectApplications,
  patchApplication,
  boostApplication,
};
