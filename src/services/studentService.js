import mongoose from 'mongoose';
import { StudentProfile } from '../models/StudentProfile.js';
import { User } from '../models/User.js';
import { searchSkills } from '../config/skills.js';
import { AppError } from '../utils/errors.js';
import { emit, EVENTS } from '../utils/events.js';

/**
 * Checks whether a student profile meets the completeness criteria:
 * - Bio of at least 30 characters
 * - At least 3 skills
 * - Weekly hours above 0
 * - At least one link
 *
 * @param {Object} profile
 * @returns {boolean}
 */
export const isProfileComplete = (profile) => {
  const bioLen = (profile.bio || '').trim().length;
  const skillsCount = (profile.skills || []).length;
  const weeklyHours = profile.weeklyHours ?? 0;
  const linksCount = (profile.links || []).length;

  return bioLen >= 30 && skillsCount >= 3 && weeklyHours > 0 && linksCount >= 1;
};

/**
 * Formats full student profile view for self (includes email).
 *
 * @param {Object} profile
 * @param {Object} user
 * @returns {Object}
 */
export const formatSelfProfile = (profile, user) => {
  return {
    id: profile._id.toString(),
    userId: user._id.toString(),
    bio: profile.bio,
    skills: profile.skills.map((s) => ({ name: s.name, level: s.level })),
    interests: profile.interests,
    sdgInterests: profile.sdgInterests,
    weeklyHours: profile.weeklyHours,
    links: profile.links.map((l) => ({ label: l.label, url: l.url })),
    passportVisible: profile.passportVisible,
    profileCompletedAwarded: profile.profileCompletedAwarded,
    ratingAvg: profile.ratingAvg,
    ratingCount: profile.ratingCount,
    onTimeRate: profile.onTimeRate,
    tasksCompleted: profile.tasksCompleted,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
    name: user.name,
    email: user.email,
    college: user.college,
    hidden: user.hidden,
    user: {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      college: user.college,
      hidden: user.hidden,
    },
  };
};

/**
 * Formats public student profile view (no email).
 *
 * @param {Object} profile
 * @param {Object} user
 * @returns {Object}
 */
export const formatPublicProfile = (profile, user) => {
  return {
    id: profile._id.toString(),
    userId: user._id.toString(),
    bio: profile.bio,
    skills: profile.skills.map((s) => ({ name: s.name, level: s.level })),
    interests: profile.interests,
    sdgInterests: profile.sdgInterests,
    weeklyHours: profile.weeklyHours,
    links: profile.links.map((l) => ({ label: l.label, url: l.url })),
    passportVisible: profile.passportVisible,
    profileCompletedAwarded: profile.profileCompletedAwarded,
    ratingAvg: profile.ratingAvg,
    ratingCount: profile.ratingCount,
    onTimeRate: profile.onTimeRate,
    tasksCompleted: profile.tasksCompleted,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
    name: user.name,
    college: user.college,
    hidden: user.hidden,
    user: {
      id: user._id.toString(),
      name: user.name,
      college: user.college,
      hidden: user.hidden,
    },
  };
};

/**
 * Searches skill vocabulary with query and category filters.
 *
 * @param {Object} query
 * @returns {Array}
 */
export const getSkills = (query) => {
  return searchSkills(query);
};

/**
 * Retrieves the authenticated student's profile, auto-creating if not found.
 *
 * @param {string|mongoose.Types.ObjectId} userId
 * @returns {Promise<Object>}
 */
export const getMyProfile = async (userId) => {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  }

  let profile = await StudentProfile.findOne({ userId });
  if (!profile) {
    profile = await StudentProfile.create({
      userId,
      bio: '',
      skills: [],
      interests: [],
      sdgInterests: [],
      weeklyHours: 0,
      links: [],
      passportVisible: false,
      profileCompletedAwarded: false,
      ratingAvg: 0,
      ratingCount: 0,
      onTimeRate: 0,
      tasksCompleted: 0,
    });
  }

  return formatSelfProfile(profile, user);
};

/**
 * Updates the authenticated student's profile.
 * Enforces explicit field picking and checks completeness.
 *
 * @param {string|mongoose.Types.ObjectId} userId
 * @param {Object} input
 * @returns {Promise<Object>}
 */
export const updateMyProfile = async (userId, input) => {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  }

  let profile = await StudentProfile.findOne({ userId });
  if (!profile) {
    profile = await StudentProfile.create({
      userId,
      bio: '',
      skills: [],
      interests: [],
      sdgInterests: [],
      weeklyHours: 0,
      links: [],
      passportVisible: false,
      profileCompletedAwarded: false,
      ratingAvg: 0,
      ratingCount: 0,
      onTimeRate: 0,
      tasksCompleted: 0,
    });
  }

  // Explicit field picking for student profile
  if (input.bio !== undefined) {
    profile.bio = input.bio.trim();
  }
  if (input.skills !== undefined) {
    profile.skills = input.skills;
  }
  if (input.interests !== undefined) {
    profile.interests = input.interests;
  }
  if (input.sdgInterests !== undefined) {
    profile.sdgInterests = input.sdgInterests;
  }
  if (input.weeklyHours !== undefined) {
    profile.weeklyHours = input.weeklyHours;
  }
  if (input.links !== undefined) {
    profile.links = input.links;
  }

  // Optional user profile fields
  let userModified = false;
  if (input.name !== undefined && input.name.trim()) {
    user.name = input.name.trim();
    userModified = true;
  }
  if (input.college !== undefined) {
    user.college = input.college.trim();
    userModified = true;
  }

  // Completeness check: bio >= 30 chars, >= 3 skills, weeklyHours > 0, >= 1 link
  let shouldEmitCompleted = false;
  if (!profile.profileCompletedAwarded && isProfileComplete(profile)) {
    profile.profileCompletedAwarded = true;
    shouldEmitCompleted = true;
  }

  await profile.save();
  if (userModified) {
    await user.save();
  }

  if (shouldEmitCompleted) {
    emit(EVENTS.PROFILE_COMPLETED, {
      userId: user._id.toString(),
      studentId: user._id.toString(),
    });
  }

  return formatSelfProfile(profile, user);
};

/**
 * Updates visibility settings for the authenticated student.
 * Hidden is stored on User; passportVisible is stored on StudentProfile.
 *
 * @param {string|mongoose.Types.ObjectId} userId
 * @param {Object} input
 * @param {boolean} [input.hidden]
 * @param {boolean} [input.passportVisible]
 * @returns {Promise<Object>}
 */
export const updateVisibility = async (userId, { hidden, passportVisible }) => {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  }

  let profile = await StudentProfile.findOne({ userId });
  if (!profile) {
    profile = await StudentProfile.create({
      userId,
      bio: '',
      skills: [],
      interests: [],
      sdgInterests: [],
      weeklyHours: 0,
      links: [],
      passportVisible: false,
      profileCompletedAwarded: false,
      ratingAvg: 0,
      ratingCount: 0,
      onTimeRate: 0,
      tasksCompleted: 0,
    });
  }

  if (hidden !== undefined) {
    user.hidden = Boolean(hidden);
    await user.save();
  }

  if (passportVisible !== undefined) {
    profile.passportVisible = Boolean(passportVisible);
    await profile.save();
  }

  const result = formatSelfProfile(profile, user);
  result.hidden = user.hidden;
  result.passportVisible = profile.passportVisible;
  return result;
};

/**
 * Retrieves public view of a student profile (no email).
 * If student is hidden, only the student and moderators can view it (everyone else gets 404).
 * On every successful view by someone other than owner, emits profile.viewed.
 *
 * @param {string} identifier User ID or Profile ID
 * @param {Object|null} viewer Authenticated viewer or null
 * @param {string} [source='direct'] Source of the view: 'search'|'direct'|'application'
 * @returns {Promise<Object>}
 */
export const getStudentProfileById = async (identifier, viewer = null, source = 'direct') => {
  if (!mongoose.Types.ObjectId.isValid(identifier)) {
    throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student profile not found');
  }

  // Lookup by student User ID or StudentProfile _id
  let profile = await StudentProfile.findOne({ userId: identifier });
  if (!profile) {
    profile = await StudentProfile.findById(identifier);
  }

  if (!profile) {
    throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student profile not found');
  }

  const studentUser = await User.findById(profile.userId);
  if (!studentUser || studentUser.role !== 'student') {
    throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student profile not found');
  }

  const isOwner = Boolean(viewer && viewer._id.toString() === studentUser._id.toString());
  const isModerator = Boolean(viewer && viewer.role === 'moderator');

  if (studentUser.hidden && !isOwner && !isModerator) {
    throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student profile not found');
  }

  // Emit profile.viewed on every successful view by someone other than the owner
  if (!isOwner) {
    const validSource = ['search', 'direct', 'application'].includes(source)
      ? source
      : 'direct';
    emit(EVENTS.PROFILE_VIEWED, {
      studentId: studentUser._id.toString(),
      viewerId: viewer ? viewer._id.toString() : null,
      viewerRole: viewer ? viewer.role : 'anonymous',
      source: validSource,
    });
  }

  return formatPublicProfile(profile, studentUser);
};

export default {
  isProfileComplete,
  formatSelfProfile,
  formatPublicProfile,
  getSkills,
  getMyProfile,
  updateMyProfile,
  updateVisibility,
  getStudentProfileById,
};
