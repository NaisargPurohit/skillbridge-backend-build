import cron from 'node-cron';
import config from '../config/env.js';
import { JobRun } from '../models/JobRun.js';
import { now as getNow, istDateString, istWeekKey } from '../utils/time.js';
import logger from '../utils/logger.js';
import { runFeedbackReveal } from './feedbackRevealJob.js';
import { runDeadlineReminders } from './deadlineRemindersJob.js';
import { runGhostCheck } from './ghostCheckJob.js';
import { runDraftCleanup } from './draftCleanupJob.js';

/**
 * Returns two-digit hour in Asia/Kolkata timezone (00-23).
 *
 * @param {Date} date
 * @returns {string}
 */
export const getIstHour = (date) => {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    hourCycle: 'h23',
  });
  return formatter.format(date).padStart(2, '0');
};

/**
 * Computes deterministic deduplication key for a job execution.
 *
 * @param {string} jobName
 * @param {Date} date
 * @returns {string}
 */
export const computeJobKey = (jobName, date) => {
  const d = date instanceof Date ? date : new Date(date);
  switch (jobName) {
    case 'feedbackReveal': {
      // Hourly key: e.g. 2026-11-03-H19
      return `${istDateString(d)}-H${getIstHour(d)}`;
    }
    case 'deadlineReminders':
    case 'ghostCheck': {
      // Daily key in IST: e.g. 2026-11-03
      return istDateString(d);
    }
    case 'draftCleanup': {
      // Weekly key in IST: e.g. 2026-W45
      return istWeekKey(d);
    }
    default:
      return `${istDateString(d)}-${d.getTime()}`;
  }
};

/**
 * Registry of core scheduled jobs with cron expression (Asia/Kolkata).
 */
export const JOBS_REGISTRY = Object.freeze({
  feedbackReveal: {
    name: 'feedbackReveal',
    cronSchedule: '0 * * * *', // Every hour at minute 0
    handler: runFeedbackReveal,
  },
  deadlineReminders: {
    name: 'deadlineReminders',
    cronSchedule: '0 9 * * *', // Daily at 09:00 IST
    handler: runDeadlineReminders,
  },
  ghostCheck: {
    name: 'ghostCheck',
    cronSchedule: '30 0 * * *', // Daily at 00:30 IST
    handler: runGhostCheck,
  },
  draftCleanup: {
    name: 'draftCleanup',
    cronSchedule: '0 0 * * 0', // Weekly on Sunday 00:00 IST
    handler: runDraftCleanup,
  },
});

let activeCronTasks = [];

/**
 * Registers node-cron schedules for all registered jobs in Asia/Kolkata timezone.
 * Runs only when ENABLE_JOBS is true.
 *
 * @param {Object} [options={}]
 * @param {boolean} [options.enableJobs=config.ENABLE_JOBS]
 * @returns {Array<import('node-cron').ScheduledTask>}
 */
export const startJobs = ({ enableJobs = config.ENABLE_JOBS } = {}) => {
  if (!enableJobs) {
    logger.info('Background jobs disabled (ENABLE_JOBS is false)');
    return [];
  }

  logger.info('Registering background jobs schedules with timezone Asia/Kolkata');

  stopJobs(); // Ensure no duplicate schedules

  for (const [jobName, def] of Object.entries(JOBS_REGISTRY)) {
    const task = cron.schedule(
      def.cronSchedule,
      async () => {
        try {
          await runOnce(jobName);
        } catch (err) {
          logger.error({ err: err.message, jobName }, 'Unhandled error in scheduled task wrapper');
        }
      },
      { timezone: 'Asia/Kolkata' }
    );
    activeCronTasks.push(task);
  }

  return activeCronTasks;
};

/**
 * Stops all running scheduled cron tasks.
 */
export const stopJobs = () => {
  for (const task of activeCronTasks) {
    if (task && typeof task.stop === 'function') {
      task.stop();
    }
  }
  activeCronTasks = [];
};

/**
 * Directly executes a background job once with safe deduplication and error handling.
 * Safe to run twice: duplicate runs for the same key do nothing.
 * Never throws out of its handler; errors are logged and recorded in JobRun.
 *
 * @param {string} jobName - Name of the registered job
 * @param {Date|string|number} [now=null] - Optional injected clock / execution timestamp
 * @param {Object} [options={}] - Optional overrides (e.g. { key: 'custom-key' })
 * @returns {Promise<{ success?: boolean, skipped?: boolean, name: string, key: string, ranAt?: Date, result?: any, error?: string }>}
 */
export const runOnce = async (jobName, now = null, options = {}) => {
  const def = JOBS_REGISTRY[jobName];
  if (!def) {
    logger.error({ jobName }, `Attempted to run unknown job: ${jobName}`);
    return {
      success: false,
      name: jobName,
      key: 'unknown',
      error: `Unknown job: ${jobName}`,
    };
  }

  const currentTime = now instanceof Date
    ? now
    : (now ? new Date(now) : getNow());

  const key = options.key || computeJobKey(jobName, currentTime);

  logger.info({ jobName, key }, `Job [${jobName}] start attempt for key ${key}`);

  // 1. Check for existing run and try to record JobRun atomically to claim execution
  let jobRun;
  try {
    const existing = await JobRun.findOne({ name: jobName, key });
    if (existing) {
      logger.info(
        { jobName, key },
        `Job [${jobName}] already executed for key ${key}; second run skipped`
      );
      return {
        skipped: true,
        name: jobName,
        key,
        reason: 'ALREADY_RUN',
      };
    }

    jobRun = await JobRun.create({
      name: jobName,
      key,
      ranAt: currentTime,
      result: null,
      error: null,
    });
  } catch (err) {
    if (err.code === 11000) {
      // E11000 duplicate key error: concurrent instance already ran for this key
      logger.info(
        { jobName, key },
        `Job [${jobName}] already executed for key ${key}; second run skipped`
      );
      return {
        skipped: true,
        name: jobName,
        key,
        reason: 'ALREADY_RUN',
      };
    }

    logger.error({ err: err.message, jobName, key }, `Failed to reserve JobRun for [${jobName}]`);
    return {
      success: false,
      name: jobName,
      key,
      error: err.message,
    };
  }

  // 2. Execute job handler
  try {
    const result = await def.handler(currentTime);
    jobRun.result = result;
    await jobRun.save();

    logger.info({ jobName, key, result }, `Job [${jobName}] finished successfully`);
    return {
      success: true,
      name: jobName,
      key,
      ranAt: currentTime,
      result,
    };
  } catch (err) {
    logger.error({ err: err.message, jobName, key }, `Job [${jobName}] execution failed`);
    jobRun.error = err.message || String(err);
    await jobRun.save();

    return {
      success: false,
      name: jobName,
      key,
      ranAt: currentTime,
      error: err.message || String(err),
    };
  }
};

export default {
  startJobs,
  stopJobs,
  runOnce,
  computeJobKey,
  getIstHour,
  JOBS_REGISTRY,
};
