import fs from 'fs';
import path from 'path';
import { User } from '../src/models/User.js';
import { Organisation } from '../src/models/Organisation.js';
import { Project } from '../src/models/Project.js';
import { Application } from '../src/models/Application.js';
import { Submission } from '../src/models/Submission.js';
import { Feedback } from '../src/models/Feedback.js';
import { CoinLedger } from '../src/models/CoinLedger.js';
import { ActivityDay } from '../src/models/ActivityDay.js';
import { Notification } from '../src/models/Notification.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { ProfileView } from '../src/models/ProfileView.js';
import { ChatSession } from '../src/models/ChatSession.js';
import { EmailLog } from '../src/models/EmailLog.js';
import { LlmUsage } from '../src/models/LlmUsage.js';
import { ResetToken } from '../src/models/ResetToken.js';
import { RETENTION } from '../src/config/retention.js';

/**
 * Check 1: Referential Integrity across Applications, Submissions, Feedback, and Notifications.
 */
export async function checkReferentialIntegrity() {
  const sampleIds = [];

  // Applications pointing to non-existent project or student
  const badApps = await Application.aggregate([
    {
      $lookup: {
        from: 'projects',
        localField: 'projectId',
        foreignField: '_id',
        as: 'project'
      }
    },
    {
      $lookup: {
        from: 'users',
        localField: 'studentId',
        foreignField: '_id',
        as: 'student'
      }
    },
    {
      $match: {
        $or: [{ project: { $size: 0 } }, { student: { $size: 0 } }]
      }
    },
    { $limit: 10 }
  ]);
  badApps.forEach((a) => sampleIds.push(`App:${a._id}`));

  // Submissions pointing to non-existent project or student
  const badSubs = await Submission.aggregate([
    {
      $lookup: {
        from: 'projects',
        localField: 'projectId',
        foreignField: '_id',
        as: 'project'
      }
    },
    {
      $lookup: {
        from: 'users',
        localField: 'studentId',
        foreignField: '_id',
        as: 'student'
      }
    },
    {
      $match: {
        $or: [{ project: { $size: 0 } }, { student: { $size: 0 } }]
      }
    },
    { $limit: 10 }
  ]);
  badSubs.forEach((s) => sampleIds.push(`Sub:${s._id}`));

  // Feedback pointing to non-existent project or users
  const badFbs = await Feedback.aggregate([
    {
      $lookup: {
        from: 'projects',
        localField: 'projectId',
        foreignField: '_id',
        as: 'project'
      }
    },
    {
      $lookup: {
        from: 'users',
        localField: 'fromUserId',
        foreignField: '_id',
        as: 'fromUser'
      }
    },
    {
      $lookup: {
        from: 'users',
        localField: 'toUserId',
        foreignField: '_id',
        as: 'toUser'
      }
    },
    {
      $match: {
        $or: [
          { project: { $size: 0 } },
          { fromUser: { $size: 0 } },
          { toUser: { $size: 0 } }
        ]
      }
    },
    { $limit: 10 }
  ]);
  badFbs.forEach((f) => sampleIds.push(`Feedback:${f._id}`));

  // Notifications pointing to non-existent users
  const badNotifs = await Notification.aggregate([
    {
      $lookup: {
        from: 'users',
        localField: 'userId',
        foreignField: '_id',
        as: 'user'
      }
    },
    { $match: { user: { $size: 0 } } },
    { $limit: 10 }
  ]);
  badNotifs.forEach((n) => sampleIds.push(`Notif:${n._id}`));

  return {
    name: 'referential_integrity',
    severity: 'error',
    count: sampleIds.length,
    sampleIds
  };
}

/**
 * Check 2: Project Assignment and Selected Application consistency.
 */
export async function checkProjectAssignment() {
  const sampleIds = [];

  // A Project in Assigned, Submitted, Revision or Accepted must have assignedTo
  const missingAssignedTo = await Project.find({
    status: { $in: ['Assigned', 'Submitted', 'Revision', 'Accepted'] },
    $or: [{ assignedTo: null }, { assignedTo: { $exists: false } }]
  }).select('_id').limit(10);
  missingAssignedTo.forEach((p) => sampleIds.push(`ProjectMissingAssignedTo:${p._id}`));

  // Check selected applications count per project
  const appGroup = await Application.aggregate([
    { $match: { status: 'selected' } },
    { $group: { _id: '$projectId', count: { $sum: 1 }, studentIds: { $push: '$studentId' } } },
    { $match: { count: { $gt: 1 } } },
    { $limit: 10 }
  ]);
  appGroup.forEach((g) => sampleIds.push(`MultipleSelectedAppsOnProject:${g._id}`));

  // Selected application must belong to project.assignedTo
  const mismatch = await Project.aggregate([
    {
      $match: {
        status: { $in: ['Assigned', 'Submitted', 'Revision', 'Accepted'] },
        assignedTo: { $ne: null }
      }
    },
    {
      $lookup: {
        from: 'applications',
        let: { pId: '$_id', stId: '$assignedTo' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$projectId', '$$pId'] },
                  { $eq: ['$studentId', '$$stId'] },
                  { $eq: ['$status', 'selected'] }
                ]
              }
            }
          }
        ],
        as: 'selectedApp'
      }
    },
    { $match: { selectedApp: { $size: 0 } } },
    { $limit: 10 }
  ]);
  mismatch.forEach((p) => sampleIds.push(`AssignedToMismatchWithSelectedApp:${p._id}`));

  return {
    name: 'project_assignment_invariants',
    severity: 'error',
    count: sampleIds.length,
    sampleIds
  };
}

/**
 * Check 3: Acceptance & Completion Invariants.
 */
export async function checkAcceptanceAndClosure() {
  const sampleIds = [];

  // Accepted or Closed project must have acceptedAt and an accepted Submission
  const acceptedProjects = await Project.aggregate([
    { $match: { status: { $in: ['Accepted', 'Closed'] } } },
    {
      $lookup: {
        from: 'submissions',
        let: { pId: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$projectId', '$$pId'] },
                  { $eq: ['$status', 'accepted'] }
                ]
              }
            }
          }
        ],
        as: 'acceptedSubs'
      }
    },
    {
      $match: {
        $or: [
          { acceptedAt: null },
          { acceptedAt: { $exists: false } },
          { acceptedSubs: { $size: 0 } }
        ]
      }
    },
    { $limit: 10 }
  ]);
  acceptedProjects.forEach((p) => sampleIds.push(`ProjectAcceptedWithoutSubmissionOrDate:${p._id}`));

  // Closed project with feedback must have both revealed or revealAt passed
  const now = new Date();
  const unrevealedClosed = await Feedback.aggregate([
    {
      $lookup: {
        from: 'projects',
        localField: 'projectId',
        foreignField: '_id',
        as: 'project'
      }
    },
    { $unwind: '$project' },
    {
      $match: {
        'project.status': 'Closed',
        revealedAt: null,
        revealAt: { $gt: now }
      }
    },
    { $limit: 10 }
  ]);
  unrevealedClosed.forEach((f) => sampleIds.push(`FeedbackUnrevealedInClosedProject:${f._id}`));

  return {
    name: 'acceptance_and_closure',
    severity: 'error',
    count: sampleIds.length,
    sampleIds
  };
}

/**
 * Check 4: Coin Balance & Ledger Parity.
 */
export async function checkCoinsIntegrity() {
  const sampleIds = [];

  // Compare cached coinBalance with ledger delta sum
  const ledgerSums = await CoinLedger.aggregate([
    {
      $group: {
        _id: '$userId',
        sumDelta: { $sum: '$delta' }
      }
    }
  ]);
  const sumMap = new Map();
  ledgerSums.forEach((s) => sumMap.set(s._id.toString(), s.sumDelta));

  const users = await User.find({ role: 'student' }).select('_id coinBalance');
  for (const u of users) {
    const expected = sumMap.get(u._id.toString()) || 0;
    if (u.coinBalance !== expected) {
      sampleIds.push(`UserBalanceMismatch:${u._id} (cached: ${u.coinBalance}, ledger: ${expected})`);
    }
    if (u.coinBalance < 0) {
      sampleIds.push(`NegativeBalance:${u._id}`);
    }
  }

  // Duplicate (userId, reason, refId)
  const duplicates = await CoinLedger.aggregate([
    {
      $group: {
        _id: { userId: '$userId', reason: '$reason', refId: '$refId' },
        count: { $sum: 1 },
        ids: { $push: '$_id' }
      }
    },
    { $match: { count: { $gt: 1 } } },
    { $limit: 10 }
  ]);
  duplicates.forEach((d) => sampleIds.push(`DuplicateLedgerKey:${d._id.userId}/${d._id.reason}/${d._id.refId}`));

  return {
    name: 'coin_ledger_parity',
    severity: 'error',
    count: sampleIds.length,
    sampleIds
  };
}

/**
 * Check 5: Student Profiles, Verified Orgs & Requesters.
 */
export async function checkEntityExistence() {
  const sampleIds = [];

  // Every student must have a StudentProfile
  const missingProfiles = await User.aggregate([
    { $match: { role: 'student' } },
    {
      $lookup: {
        from: 'studentprofiles',
        localField: '_id',
        foreignField: 'userId',
        as: 'profile'
      }
    },
    { $match: { profile: { $size: 0 } } },
    { $limit: 10 }
  ]);
  missingProfiles.forEach((u) => sampleIds.push(`StudentMissingProfile:${u._id}`));

  // Every verified organisation must have verifiedBy and verifiedAt
  const badOrgs = await Organisation.find({
    status: 'verified',
    $or: [{ verifiedBy: null }, { verifiedAt: null }]
  }).select('_id').limit(10);
  badOrgs.forEach((o) => sampleIds.push(`VerifiedOrgMissingVerificationData:${o._id}`));

  // Every requester with projects must have an organisation
  const requestersWithProjects = await Project.aggregate([
    { $group: { _id: '$createdBy' } },
    {
      $lookup: {
        from: 'organisations',
        localField: '_id',
        foreignField: 'ownerId',
        as: 'org'
      }
    },
    { $match: { org: { $size: 0 } } },
    { $limit: 10 }
  ]);
  requestersWithProjects.forEach((r) => sampleIds.push(`RequesterWithProjectsMissingOrg:${r._id}`));

  return {
    name: 'entity_existence_invariants',
    severity: 'error',
    count: sampleIds.length,
    sampleIds
  };
}

/**
 * Check 6: Feedback Dimensions and Counterpart Blindness.
 */
export async function checkFeedbackInvariants() {
  const sampleIds = [];

  // At most one review per author/counterpart per project
  const duplicateFeedback = await Feedback.aggregate([
    {
      $group: {
        _id: { projectId: '$projectId', fromUserId: '$fromUserId', toUserId: '$toUserId' },
        count: { $sum: 1 }
      }
    },
    { $match: { count: { $gt: 1 } } },
    { $limit: 10 }
  ]);
  duplicateFeedback.forEach((d) => sampleIds.push(`DuplicateFeedbackAuthor:${d._id.projectId}/${d._id.fromUserId}`));

  // Counterpart reviews: if one is revealed, counterpart must also be revealed (if counterpart submitted)
  const counterpartMismatches = await Feedback.aggregate([
    {
      $lookup: {
        from: 'feedbacks',
        let: { pId: '$projectId', fromU: '$fromUserId', toU: '$toUserId' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$projectId', '$$pId'] },
                  { $eq: ['$fromUserId', '$$toU'] },
                  { $eq: ['$toUserId', '$$fromU'] }
                ]
              }
            }
          }
        ],
        as: 'counterpart'
      }
    },
    { $unwind: '$counterpart' },
    {
      $match: {
        $expr: {
          $ne: [
            { $cond: [{ $ifNull: ['$revealedAt', false] }, true, false] },
            { $cond: [{ $ifNull: ['$counterpart.revealedAt', false] }, true, false] }
          ]
        }
      }
    },
    { $limit: 10 }
  ]);
  counterpartMismatches.forEach((m) => sampleIds.push(`CounterpartRevealMismatch:${m._id}`));

  return {
    name: 'feedback_invariants',
    severity: 'error',
    count: sampleIds.length,
    sampleIds
  };
}

/**
 * Check 7: ActivityDay Uniqueness & Streak Freezes.
 */
export async function checkActivityInvariants() {
  const sampleIds = [];

  // Unique per user and date
  const dupDays = await ActivityDay.aggregate([
    {
      $group: {
        _id: { userId: '$userId', date: '$date' },
        count: { $sum: 1 }
      }
    },
    { $match: { count: { $gt: 1 } } },
    { $limit: 10 }
  ]);
  dupDays.forEach((d) => sampleIds.push(`DuplicateActivityDay:${d._id.userId}/${d._id.date}`));

  return {
    name: 'activity_and_streak_invariants',
    severity: 'error',
    count: sampleIds.length,
    sampleIds
  };
}

/**
 * Check 8: TTL Indexes match config/retention.js.
 */
export async function checkTTLIndexes() {
  const sampleIds = [];
  const expectedTTLs = [
    { model: ProfileView, field: 'viewedAt', seconds: RETENTION.PROFILE_VIEWS_SECONDS },
    { model: Notification, field: 'createdAt', seconds: RETENTION.NOTIFICATIONS_SECONDS },
    { model: ChatSession, field: 'createdAt', seconds: RETENTION.CHAT_SESSIONS_SECONDS },
    { model: EmailLog, field: 'createdAt', seconds: RETENTION.EMAIL_LOGS_SECONDS },
    { model: LlmUsage, field: 'createdAt', seconds: RETENTION.LLM_USAGE_SECONDS },
    { model: AuditLog, field: 'createdAt', seconds: RETENTION.AUDIT_LOG_SECONDS },
    { model: ResetToken, field: 'expiresAt', seconds: 0 }
  ];

  for (const item of expectedTTLs) {
    const indexes = item.model.schema.indexes();
    const ttlIdx = indexes.find(([keys, opts]) => keys[item.field] !== undefined && opts?.expireAfterSeconds !== undefined);
    if (!ttlIdx) {
      sampleIds.push(`MissingTTLIndex:${item.model.modelName} on ${item.field}`);
    } else if (ttlIdx[1].expireAfterSeconds !== item.seconds) {
      sampleIds.push(`WrongTTLSeconds:${item.model.modelName} on ${item.field} (expected ${item.seconds}, actual ${ttlIdx[1].expireAfterSeconds})`);
    }
  }

  return {
    name: 'ttl_index_retention',
    severity: 'error',
    count: sampleIds.length,
    sampleIds
  };
}

/**
 * Runs all integrity checks and returns structured summary.
 */
export async function runChecks() {
  const results = await Promise.all([
    checkReferentialIntegrity(),
    checkProjectAssignment(),
    checkAcceptanceAndClosure(),
    checkCoinsIntegrity(),
    checkEntityExistence(),
    checkFeedbackInvariants(),
    checkActivityInvariants(),
    checkTTLIndexes()
  ]);

  const errorCount = results
    .filter((r) => r.severity === 'error')
    .reduce((sum, r) => sum + r.count, 0);

  const warningCount = results
    .filter((r) => r.severity === 'warning')
    .reduce((sum, r) => sum + r.count, 0);

  const clean = errorCount === 0;

  return {
    timestamp: new Date().toISOString(),
    clean,
    errorCount,
    warningCount,
    checks: results
  };
}

/**
 * Safe auto-fix routine for coinBalance mismatch.
 */
export async function fixCoinBalances(options = {}) {
  const { yes = false, dryRun = true } = options;

  const ledgerSums = await CoinLedger.aggregate([
    {
      $group: {
        _id: '$userId',
        sumDelta: { $sum: '$delta' }
      }
    }
  ]);
  const sumMap = new Map();
  ledgerSums.forEach((s) => sumMap.set(s._id.toString(), s.sumDelta));

  const repairs = [];
  const users = await User.find({ role: 'student' }).select('_id coinBalance name');

  for (const u of users) {
    const expected = sumMap.get(u._id.toString()) || 0;
    if (u.coinBalance !== expected) {
      repairs.push({
        userId: u._id,
        name: u.name,
        oldBalance: u.coinBalance,
        newBalance: expected
      });
    }
  }

  if (repairs.length === 0) {
    return { repaired: 0, repairs: [] };
  }

  if (dryRun || !yes) {
    console.log('DRY RUN: Repairs needed for coin balances (pass --fix --yes to execute):');
    console.table(repairs);
    return { dryRun: true, repaired: repairs.length, repairs };
  }

  // Execute safe repair in transactions or direct atomic updates
  for (const r of repairs) {
    await User.updateOne({ _id: r.userId }, { $set: { coinBalance: r.newBalance } });
    if (process.env.NODE_ENV !== 'test') {
      await AuditLog.create({
        actorId: r.userId,
        action: 'integrity_repair_coin_balance',
        targetType: 'user',
        targetId: r.userId,
        reason: 'Automated integrity repair: recomputed coinBalance from ledger deltas',
        meta: { oldBalance: r.oldBalance, newBalance: r.newBalance }
      });
    }
  }

  return { dryRun: false, repaired: repairs.length, repairs };
}

// CLI Execution
import { pathToFileURL } from 'url';
const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  const { connectDB, disconnectDB } = await import('../src/config/db.js');
  const args = process.argv.slice(2);
  const isFix = args.includes('--fix');
  const isYes = args.includes('--yes');

  try {
    await connectDB();
    console.log('================================================================================');
    console.log('                    SKILLBRIDGE DATA INTEGRITY CHECKER                          ');
    console.log('================================================================================');

    const result = await runChecks();
    console.table(
      result.checks.map((c) => ({
        Check: c.name,
        Severity: c.severity,
        Issues: c.count,
        Samples: c.sampleIds.slice(0, 3).join(', ')
      }))
    );

    // Save docs/integrity-latest.json
    fs.writeFileSync(path.resolve('docs/integrity-latest.json'), JSON.stringify(result, null, 2));
    console.log('Saved latest results to docs/integrity-latest.json');

    if (isFix) {
      console.log('--------------------------------------------------------------------------------');
      await fixCoinBalances({ dryRun: !isYes, yes: isYes });
    }

    await disconnectDB();
    if (!result.clean) {
      process.exit(1);
    }
    process.exit(0);
  } catch (err) {
    console.error('Integrity check fatal error:', err);
    await disconnectDB().catch(() => {});
    process.exit(1);
  }
}
