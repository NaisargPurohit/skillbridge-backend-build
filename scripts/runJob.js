#!/usr/bin/env node
import { connectDB, disconnectDB } from '../src/config/db.js';
import { runOnce } from '../src/jobs/index.js';
import logger from '../src/utils/logger.js';

const jobName = process.argv[2];
if (!jobName) {
  console.error('Usage: node scripts/runJob.js <feedbackReveal|deadlineReminders|ghostCheck|draftCleanup>');
  process.exit(1);
}

const main = async () => {
  try {
    await connectDB();
    const result = await runOnce(jobName);
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    logger.error({ err: err.message }, 'Failed to run job script');
    process.exit(1);
  } finally {
    await disconnectDB();
  }
};

main();

