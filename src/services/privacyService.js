import bcrypt from 'bcrypt';
import crypto from 'node:crypto';
import { RETENTION, RETENTION_DESCRIPTIONS } from '../config/retention.js';
import { User } from '../models/User.js';
import { StudentProfile } from '../models/StudentProfile.js';
import { Organisation } from '../models/Organisation.js';
import { Project } from '../models/Project.js';
import { Application } from '../models/Application.js';
import { Submission } from '../models/Submission.js';
import { Feedback } from '../models/Feedback.js';
import { CoinLedger } from '../models/CoinLedger.js';
import { Notification } from '../models/Notification.js';
import { SavedSearch } from '../models/SavedSearch.js';
import { ProfileView } from '../models/ProfileView.js';
import { ChatSession } from '../models/ChatSession.js';
import { EmailLog } from '../models/EmailLog.js';
import { LlmUsage } from '../models/LlmUsage.js';
import { AuditLog } from '../models/AuditLog.js';
import { auditService } from './auditService.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

/**
 * Startup check: Verifies all TTL indexes against config/retention.js and logs warnings if mismatched.
 *
 * @param {typeof logger} [log=logger]
 * @returns {Array<{ model: string, match: boolean, expected: number, actual?: number, reason?: string }>}
 */
export const checkRetentionIndexes = (log = logger) => {
  const modelsToCheck = [
    { name: 'ProfileView', model: ProfileView, expectedSeconds: RETENTION.PROFILE_VIEWS_SECONDS },
    { name: 'ChatSession', model: ChatSession, expectedSeconds: RETENTION.CHAT_SESSIONS_SECONDS },
    { name: 'Notification', model: Notification, expectedSeconds: RETENTION.NOTIFICATIONS_SECONDS },
    { name: 'EmailLog', model: EmailLog, expectedSeconds: RETENTION.EMAIL_LOGS_SECONDS },
    { name: 'LlmUsage', model: LlmUsage, expectedSeconds: RETENTION.LLM_USAGE_SECONDS },
    { name: 'AuditLog', model: AuditLog, expectedSeconds: RETENTION.AUDIT_LOG_SECONDS },
  ];

  const results = [];

  for (const item of modelsToCheck) {
    const indexes = item.model.schema.indexes();
    const ttlIndex = indexes.find(
      ([, opts]) => opts && typeof opts.expireAfterSeconds === 'number'
    );

    if (!ttlIndex) {
      log?.warn(
        { model: item.name, expectedSeconds: item.expectedSeconds },
        `Retention startup warning: Model ${item.name} does not have a TTL index defined`
      );
      results.push({
        model: item.name,
        match: false,
        expected: item.expectedSeconds,
        reason: 'missing_ttl_index',
      });
    } else if (ttlIndex[1].expireAfterSeconds !== item.expectedSeconds) {
      log?.warn(
        {
          model: item.name,
          expectedSeconds: item.expectedSeconds,
          actualSeconds: ttlIndex[1].expireAfterSeconds,
        },
        `Retention startup warning: TTL index on ${item.name} does not match retention config`
      );
      results.push({
        model: item.name,
        match: false,
        expected: item.expectedSeconds,
        actual: ttlIndex[1].expireAfterSeconds,
        reason: 'ttl_mismatch',
      });
    } else {
      results.push({
        model: item.name,
        match: true,
        expected: item.expectedSeconds,
        actual: ttlIndex[1].expireAfterSeconds,
      });
    }
  }

  return results;
};

/**
 * Returns plain-language data retention policies and retention day numbers.
 *
 * @returns {Object}
 */
export const getRetentionPolicy = () => {
  const policies = Object.entries(RETENTION_DESCRIPTIONS).map(([key, info]) => ({
    key,
    category: info.category,
    days: info.days,
    description: info.description,
  }));

  return {
    retention: {
      profileViews: RETENTION.PROFILE_VIEWS_DAYS,
      chatSessions: RETENTION.CHAT_SESSIONS_DAYS,
      notifications: RETENTION.NOTIFICATIONS_DAYS,
      emailLogs: RETENTION.EMAIL_LOGS_DAYS,
      llmUsage: RETENTION.LLM_USAGE_DAYS,
      auditLog: RETENTION.AUDIT_LOG_DAYS,
    },
    days: {
      profileViews: RETENTION.PROFILE_VIEWS_DAYS,
      chatSessions: RETENTION.CHAT_SESSIONS_DAYS,
      notifications: RETENTION.NOTIFICATIONS_DAYS,
      emailLogs: RETENTION.EMAIL_LOGS_DAYS,
      llmUsage: RETENTION.LLM_USAGE_DAYS,
      auditLog: RETENTION.AUDIT_LOG_DAYS,
    },
    policies,
    summary: policies.map((p) => ({
      category: p.category,
      days: p.days,
      policy: `${p.category} are retained for ${p.days} days, then automatically and permanently purged.`,
    })),
  };
};

/**
 * Exports all personal data belonging to the caller.
 *
 * @param {string|import('mongoose').Types.ObjectId} userId
 * @returns {Promise<Object>}
 */
export const exportUserData = async (userId) => {
  const user = await User.findById(userId).select('-passwordHash').lean();
  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User account not found');
  }
  user.id = user._id.toString();

  const [
    studentProfile,
    organisations,
    applications,
    submissions,
    feedbackWritten,
    ledgerEntries,
    notifications,
    savedSearches,
  ] = await Promise.all([
    StudentProfile.findOne({ userId }).lean(),
    Organisation.find({ ownerId: userId }).lean(),
    Application.find({ studentId: userId }).lean(),
    Submission.find({ $or: [{ studentId: userId }, { submittedBy: userId }] }).lean(),
    Feedback.find({ fromUserId: userId }).lean(),
    CoinLedger.find({ userId }).sort({ createdAt: -1 }).lean(),
    Notification.find({ userId }).sort({ createdAt: -1 }).lean(),
    SavedSearch.find({ userId }).lean(),
  ]);

  return {
    user,
    profile: studentProfile || (organisations.length > 0 ? organisations[0] : null),
    studentProfile: studentProfile || null,
    organisations: organisations || [],
    applications: applications || [],
    submissions: submissions || [],
    feedback: feedbackWritten || [],
    feedbackWritten: feedbackWritten || [],
    ledger: ledgerEntries || [],
    ledgerEntries: ledgerEntries || [],
    notifications: notifications || [],
    savedSearches: savedSearches || [],
    exportedAt: new Date().toISOString(),
  };
};

/**
 * Permanently deletes and anonymises a user account.
 * Blocked if active tasks exist (Assigned, Submitted, Revision).
 *
 * @param {string|import('mongoose').Types.ObjectId} userId
 * @param {string} password
 * @param {string} confirm
 * @returns {Promise<{ message: string, user: Object }>}
 */
export const deleteAccount = async (userId, password, confirm) => {
  if (confirm !== 'DELETE') {
    throw new AppError(400, 'VALIDATION_ERROR', "Confirmation must be exact string 'DELETE'");
  }

  const user = await User.findById(userId).select('+passwordHash');
  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User account not found');
  }

  // Verify caller's password
  const isMatch = await bcrypt.compare(password, user.passwordHash);
  if (!isMatch) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Incorrect password');
  }

  // Active task states that block deletion
  const ACTIVE_STATES = ['Assigned', 'Submitted', 'Revision'];

  // Check student active tasks (as assigned student or team member)
  const studentActiveTasksCount = await Project.countDocuments({
    status: { $in: ACTIVE_STATES },
    $or: [{ assignedTo: user._id }, { team: user._id }],
  });

  if (studentActiveTasksCount > 0) {
    throw new AppError(
      409,
      'ACTIVE_WORK',
      'Cannot delete account with active tasks (Assigned, Submitted, or Revision)'
    );
  }

  // Check requester active tasks
  const requesterDirectTasksCount = await Project.countDocuments({
    createdBy: user._id,
    status: { $in: ACTIVE_STATES },
  });

  if (requesterDirectTasksCount > 0) {
    throw new AppError(
      409,
      'ACTIVE_WORK',
      'Cannot delete account with active tasks (Assigned, Submitted, or Revision)'
    );
  }

  const userOrgs = await Organisation.find({ ownerId: user._id }).select('_id').lean();
  if (userOrgs.length > 0) {
    const orgIds = userOrgs.map((o) => o._id);
    const orgActiveTasksCount = await Project.countDocuments({
      orgId: { $in: orgIds },
      status: { $in: ACTIVE_STATES },
    });

    if (orgActiveTasksCount > 0) {
      throw new AppError(
        409,
        'ACTIVE_WORK',
        'Cannot delete account with active tasks (Assigned, Submitted, or Revision)'
      );
    }
  }

  // 1. Delete personal data collections
  await Promise.all([
    StudentProfile.deleteMany({ userId: user._id }),
    ProfileView.deleteMany({ studentId: user._id }),
    ChatSession.deleteMany({ userId: user._id }),
    Notification.deleteMany({ userId: user._id }),
    SavedSearch.deleteMany({ userId: user._id }),
  ]);

  // If user owned organisations, remove personal contact email
  if (userOrgs.length > 0) {
    await Organisation.updateMany(
      { ownerId: user._id },
      { $set: { contactEmail: `deleted-${user._id.toString()}@invalid` } }
    );
  }

  // 2. Anonymise user account:
  // name becomes 'Deleted user', email becomes deleted-<id>@invalid,
  // increment tokenVersion, mark suspended/hidden, invalidate password
  const randomSalt = await bcrypt.genSalt(10);
  const scrambledHash = await bcrypt.hash(crypto.randomUUID(), randomSalt);

  user.name = 'Deleted user';
  user.email = `deleted-${user._id.toString()}@invalid`;
  user.passwordHash = scrambledHash;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  user.suspended = true;
  user.hidden = true;
  await user.save();

  // 3. Record audit entry without personal data
  await auditService.record(
    user._id,
    'USER_ACCOUNT_DELETED',
    'User',
    user._id,
    'User account deleted and anonymised',
    { anonymised: true }
  );

  return {
    message: 'Account deleted and personal data anonymised successfully',
    userId: user._id.toString(),
  };
};

export const privacyService = {
  checkRetentionIndexes,
  getRetentionPolicy,
  exportUserData,
  deleteAccount,
};

export default privacyService;
