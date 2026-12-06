import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { pathToFileURL } from 'url';
import { User } from '../src/models/User.js';
import { Organisation } from '../src/models/Organisation.js';
import { Project } from '../src/models/Project.js';
import {
  DEMO_REQUESTER_EMAILS,
  DEMO_ORG_NAMES,
  DEMO_TASK_TITLES,
} from './seedDemo.js';

/**
 * Validates CLI preconditions before touching any database.
 * Refuses to run unless MONGO_URI is set and --confirm is passed.
 */
export function assertUnseedDemoPreconditions({
  argv = process.argv.slice(2),
  env = process.env,
} = {}) {
  if (!argv.includes('--confirm')) {
    throw new Error(
      'Refusing to run unseed:demo without --confirm flag. Pass --confirm to proceed.'
    );
  }
  if (!env.MONGO_URI || !String(env.MONGO_URI).trim()) {
    throw new Error(
      'Refusing to run unseed:demo: MONGO_URI environment variable is not set.'
    );
  }
}

/**
 * Removes ONLY the documents created by seedDemo (matched by their stable keys).
 * Never modifies or deletes real users, organisations, wallets, or tasks.
 */
export async function unseedDemo() {
  const demoUsers = await User.find({
    email: { $in: DEMO_REQUESTER_EMAILS },
    role: 'requester',
  }).select('_id');
  const demoUserIds = demoUsers.map((u) => u._id);

  const demoOrgs = await Organisation.find({
    name: { $in: DEMO_ORG_NAMES },
    ...(demoUserIds.length > 0 ? { ownerId: { $in: demoUserIds } } : {}),
  }).select('_id');
  const demoOrgIds = demoOrgs.map((o) => o._id);

  let projectsDeleted = 0;
  if (demoOrgIds.length > 0) {
    const projectRes = await Project.deleteMany({
      orgId: { $in: demoOrgIds },
      'scopeCard.title': { $in: DEMO_TASK_TITLES },
    });
    projectsDeleted = projectRes.deletedCount || 0;
  }

  let orgsDeleted = 0;
  if (demoOrgIds.length > 0) {
    const orgRes = await Organisation.deleteMany({
      _id: { $in: demoOrgIds },
      name: { $in: DEMO_ORG_NAMES },
    });
    orgsDeleted = orgRes.deletedCount || 0;
  }

  let requestersDeleted = 0;
  if (demoUserIds.length > 0) {
    const userRes = await User.deleteMany({
      _id: { $in: demoUserIds },
      email: { $in: DEMO_REQUESTER_EMAILS },
    });
    requestersDeleted = userRes.deletedCount || 0;
  }

  return {
    projectsDeleted,
    orgsDeleted,
    requestersDeleted,
  };
}

// Direct CLI execution
const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  dotenv.config();
  (async () => {
    try {
      assertUnseedDemoPreconditions({
        argv: process.argv.slice(2),
        env: process.env,
      });
      await mongoose.connect(process.env.MONGO_URI);
      const summary = await unseedDemo();
      console.log('Demo unseed completed:', JSON.stringify(summary));
      await mongoose.disconnect();
      process.exit(0);
    } catch (err) {
      console.error('Demo unseed failed:', err.message);
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect().catch(() => {});
      }
      process.exit(1);
    }
  })();
}

export default unseedDemo;
