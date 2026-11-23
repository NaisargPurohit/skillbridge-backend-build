import mongoose from 'mongoose';
import { User } from '../src/models/User.js';
import { Project } from '../src/models/Project.js';
import { Application } from '../src/models/Application.js';
import { Submission } from '../src/models/Submission.js';
import { Feedback } from '../src/models/Feedback.js';
import { CoinLedger } from '../src/models/CoinLedger.js';
import { ActivityDay } from '../src/models/ActivityDay.js';
import { Notification } from '../src/models/Notification.js';
import { ProfileView } from '../src/models/ProfileView.js';
import { SavedSearch } from '../src/models/SavedSearch.js';
import { Report } from '../src/models/Report.js';
import { AuditLog } from '../src/models/AuditLog.js';

/**
 * Extracts the winning plan stage, index name, and metrics from explain stats.
 */
function extractExplainMetrics(explainResult) {
  const executionStats = explainResult.executionStats || {};
  let stages = executionStats.executionStages || {};

  let winningStage = stages.stage || 'UNKNOWN';
  let indexName = stages.indexName || null;
  let hasInMemorySort = winningStage === 'SORT';

  // Traverse nested stages
  let curr = stages;
  while (curr && curr.inputStage) {
    curr = curr.inputStage;
    if (curr.indexName && !indexName) {
      indexName = curr.indexName;
    }
    if (curr.stage === 'SORT') {
      hasInMemorySort = true;
    }
  }

  const nReturned = executionStats.nReturned ?? 0;
  const totalDocsExamined = executionStats.totalDocsExamined ?? 0;
  const executionTimeMillis = executionStats.executionTimeMillis ?? 0;
  const isCollscan = winningStage === 'COLLSCAN' || (stages.inputStage && stages.inputStage.stage === 'COLLSCAN');
  const docScanRatio = nReturned > 0 ? totalDocsExamined / nReturned : totalDocsExamined;
  const highScanRatio = docScanRatio > 10;

  return {
    winningStage,
    indexName: indexName || (isCollscan ? 'NONE (COLLSCAN)' : 'PRIMARY_OR_OTHER'),
    isCollscan,
    hasInMemorySort,
    nReturned,
    totalDocsExamined,
    docScanRatio: Math.round(docScanRatio * 100) / 100,
    executionTimeMillis,
    highScanRatio
  };
}

/**
 * The 25 most critical query definitions.
 */
export const AUDIT_QUERIES = [
  {
    name: '1. Task text search',
    run: async () => {
      return Project.find({ $text: { $search: 'Design' }, status: 'Published' }).explain('executionStats');
    }
  },
  {
    name: '2. Task search with compensation & due date filter',
    run: async () => {
      return Project.find({
        status: 'Published',
        'scopeCard.compensation': 'paid',
        'scopeCard.dueDate': { $gte: new Date() }
      }).sort({ publishedAt: -1 }).explain('executionStats');
    }
  },
  {
    name: '3. Task search with green filter and recency sort',
    run: async () => {
      return Project.find({
        status: 'Published',
        'scopeCard.isGreen': true
      }).sort({ publishedAt: -1 }).explain('executionStats');
    }
  },
  {
    name: '4. Task search sorted by dueDate',
    run: async () => {
      return Project.find({
        status: 'Published'
      }).sort({ 'scopeCard.dueDate': 1 }).explain('executionStats');
    }
  },
  {
    name: '5. Early-access visibility filter query',
    run: async () => {
      return Project.find({
        status: 'Published',
        visibleToAllAt: { $lte: new Date() }
      }).sort({ publishedAt: -1 }).explain('executionStats');
    }
  },
  {
    name: '6. Applicants for project (sorted boosted first)',
    run: async (ctx) => {
      return Application.find({
        projectId: ctx.sampleProjectId
      }).sort({ boosted: -1, createdAt: 1 }).explain('executionStats');
    }
  },
  {
    name: '7. Student active projects dashboard',
    run: async (ctx) => {
      return Project.find({
        assignedTo: ctx.sampleStudentId,
        status: { $in: ['Assigned', 'Submitted', 'Revision'] }
      }).sort({ 'scopeCard.dueDate': 1 }).explain('executionStats');
    }
  },
  {
    name: '8. Student upcoming deadlines',
    run: async (ctx) => {
      return Project.find({
        assignedTo: ctx.sampleStudentId,
        status: 'Assigned',
        'scopeCard.dueDate': { $gte: new Date(), $lte: new Date(Date.now() + 7 * 86400000) }
      }).explain('executionStats');
    }
  },
  {
    name: '9. Requester task status breakdown',
    run: async (ctx) => {
      return Project.find({
        createdBy: ctx.sampleRequesterId,
        status: 'Published'
      }).explain('executionStats');
    }
  },
  {
    name: '10. Requester submission review queue',
    run: async (ctx) => {
      return Project.find({
        createdBy: ctx.sampleRequesterId,
        status: 'Submitted'
      }).explain('executionStats');
    }
  },
  {
    name: '11. Wallet history query (latest 10 entries)',
    run: async (ctx) => {
      return CoinLedger.find({
        userId: ctx.sampleStudentId
      }).sort({ createdAt: -1 }).limit(10).explain('executionStats');
    }
  },
  {
    name: '12. Wallet idempotency key verification',
    run: async (ctx) => {
      return CoinLedger.find({
        userId: ctx.sampleStudentId,
        reason: 'signup_bonus',
        refId: ctx.sampleStudentId.toString()
      }).explain('executionStats');
    }
  },
  {
    name: '13. Notifications list (newest first)',
    run: async (ctx) => {
      return Notification.find({
        userId: ctx.sampleStudentId
      }).sort({ createdAt: -1 }).limit(20).explain('executionStats');
    }
  },
  {
    name: '14. Unread notification count query',
    run: async (ctx) => {
      return Notification.find({
        userId: ctx.sampleStudentId,
        readAt: null
      }).explain('executionStats');
    }
  },
  {
    name: '15. Streak month calendar active days',
    run: async (ctx) => {
      const monthPrefix = new Date().toISOString().slice(0, 7);
      return ActivityDay.find({
        userId: ctx.sampleStudentId,
        date: { $gte: `${monthPrefix}-01`, $lte: `${monthPrefix}-31` }
      }).explain('executionStats');
    }
  },
  {
    name: '16. Impact Passport completed work build',
    run: async (ctx) => {
      return Project.find({
        assignedTo: ctx.sampleStudentId,
        status: { $in: ['Accepted', 'Closed'] },
        removed: false
      }).explain('executionStats');
    }
  },
  {
    name: '17. Feedback by project (both reviews)',
    run: async (ctx) => {
      return Feedback.find({
        projectId: ctx.sampleProjectId
      }).explain('executionStats');
    }
  },
  {
    name: '18. Feedback due for automatic timed reveal',
    run: async () => {
      return Feedback.find({
        revealedAt: null,
        revealAt: { $lte: new Date() }
      }).explain('executionStats');
    }
  },
  {
    name: '19. Student recent revealed feedback for dashboard',
    run: async (ctx) => {
      return Feedback.find({
        toUserId: ctx.sampleStudentId,
        revealedAt: { $ne: null }
      }).sort({ createdAt: -1 }).limit(3).explain('executionStats');
    }
  },
  {
    name: '20. Saved searches matching project publication',
    run: async () => {
      return SavedSearch.find({
        alertsEnabled: true
      }).explain('executionStats');
    }
  },
  {
    name: '21. Student profile views list (recent first)',
    run: async (ctx) => {
      return ProfileView.find({
        studentId: ctx.sampleStudentId
      }).sort({ viewedAt: -1 }).limit(20).explain('executionStats');
    }
  },
  {
    name: '22. Moderator open report queue',
    run: async () => {
      return Report.find({
        status: 'open'
      }).sort({ createdAt: -1 }).explain('executionStats');
    }
  },
  {
    name: '23. Moderator audit log page (newest first)',
    run: async () => {
      return AuditLog.find().sort({ createdAt: -1 }).limit(20).explain('executionStats');
    }
  },
  {
    name: '24. Match candidate project fetch (sharing skills)',
    run: async () => {
      return Project.find({
        status: 'Published',
        'scopeCard.skills.name': { $in: ['react', 'python', 'sql'] }
      }).sort({ publishedAt: -1 }).limit(200).explain('executionStats');
    }
  },
  {
    name: '25. Stale draft cleanup query',
    run: async () => {
      const sixtyDaysAgo = new Date(Date.now() - 60 * 86400000);
      return Project.find({
        status: 'Draft',
        updatedAt: { $lte: sixtyDaysAgo }
      }).explain('executionStats');
    }
  }
];

/**
 * Runs the audit on all 25 queries against the active connection.
 */
export async function runIndexAudit() {
  // Ensure indexes are built
  await Promise.all([
    User.init(),
    Project.init(),
    Application.init(),
    Submission.init(),
    Feedback.init(),
    CoinLedger.init(),
    ActivityDay.init(),
    Notification.init(),
    ProfileView.init(),
    SavedSearch.init(),
    Report.init(),
    AuditLog.init()
  ]);

  // Find sample context IDs
  const sampleStudent = await User.findOne({ role: 'student' }).select('_id');
  const sampleRequester = await User.findOne({ role: 'requester' }).select('_id');
  const sampleProject = await Project.findOne({ status: 'Closed' }).select('_id');

  const ctx = {
    sampleStudentId: sampleStudent?._id || new mongoose.Types.ObjectId(),
    sampleRequesterId: sampleRequester?._id || new mongoose.Types.ObjectId(),
    sampleProjectId: sampleProject?._id || new mongoose.Types.ObjectId()
  };

  const results = [];
  let collscanCount = 0;

  for (const q of AUDIT_QUERIES) {
    const explainRes = await q.run(ctx);
    const metrics = extractExplainMetrics(explainRes);

    if (metrics.isCollscan) {
      collscanCount++;
    }

    results.push({
      query: q.name,
      stage: metrics.winningStage,
      indexUsed: metrics.indexName,
      inMemorySort: metrics.hasInMemorySort,
      docsExamined: metrics.totalDocsExamined,
      returned: metrics.nReturned,
      timeMs: metrics.executionTimeMillis,
      collscan: metrics.isCollscan
    });
  }

  // Find unused or duplicate indexes using $indexStats if supported
  let indexStats = [];
  try {
    indexStats = await Project.aggregate([{ $indexStats: {} }]);
  } catch {
    // $indexStats might not be available in all in-memory topologies
  }

  return {
    results,
    collscanCount,
    indexStats
  };
}

// CLI Execution
import { pathToFileURL } from 'url';
const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  const { connectDB, disconnectDB } = await import('../src/config/db.js');
  try {
    await connectDB();
    console.log('================================================================================');
    console.log('                     SKILLBRIDGE INDEX & QUERY AUDIT                            ');
    console.log('================================================================================');

    const { results, collscanCount } = await runIndexAudit();
    console.table(results);
    console.log('--------------------------------------------------------------------------------');
    console.log(`COLLSCAN count: ${collscanCount} / ${results.length}`);

    await disconnectDB();
    process.exit(collscanCount > 0 ? 1 : 0);
  } catch (err) {
    console.error('Audit fatal error:', err);
    await disconnectDB().catch(() => {});
    process.exit(1);
  }
}
