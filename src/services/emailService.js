import crypto from 'crypto';
import nodemailer from 'nodemailer';
import config from '../config/env.js';
import { EmailLog } from '../models/EmailLog.js';
import { User } from '../models/User.js';
import { templates } from '../templates/email/index.js';
import { logger } from '../utils/logger.js';
import { now } from '../utils/time.js';

/**
 * Anonymizes an email address to a SHA-256 slice + domain.
 * Ensures logs and database records never contain raw PII.
 *
 * @param {string} email
 * @returns {string}
 */
export const hashEmail = (email) => {
  if (!email || typeof email !== 'string') return 'unknown@unknown';
  const parts = email.trim().toLowerCase().split('@');
  const domain = parts.length > 1 ? parts[parts.length - 1] : 'unknown';
  const hash = crypto.createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 12);
  return `${hash}@${domain}`;
};

/**
 * Sleep helper for retry backoff.
 *
 * @param {number} ms
 * @returns {Promise<void>}
 */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Active custom adapter override (for testing)
let customAdapter = null;

/**
 * Sets a custom email adapter (useful for unit & integration testing).
 * Pass null to restore default environment adapter.
 *
 * @param {{ sendMail: Function }|null} adapter
 */
export const setCustomAdapter = (adapter) => {
  customAdapter = adapter;
};

/**
 * Returns the active email adapter based on environment configuration or override.
 *
 * @returns {{ sendMail: Function, name: string }}
 */
export const getAdapter = () => {
  if (customAdapter) {
    return customAdapter;
  }

  const provider = (config.EMAIL_PROVIDER || 'console').toLowerCase();

  if (provider === 'smtp') {
    const transporter = nodemailer.createTransport(config.SMTP_URL);
    return {
      name: 'smtp',
      sendMail: async (mailOptions) => {
        return transporter.sendMail({
          from: 'SkillBridge <noreply@skillbridge.edu>',
          ...mailOptions,
        });
      },
    };
  }

  // Console / mock provider (used in development, test, and default)
  return {
    name: 'console',
    sendMail: async ({ to, subject, text, html }) => {
      logger.info(
        {
          to: hashEmail(to),
          subject,
          textLength: text?.length,
          htmlLength: html?.length,
        },
        '[EmailService:Console] Email dispatched to console'
      );
      return { messageId: `console-${Date.now()}` };
    },
  };
};

/**
 * Sends a transactional email safely.
 * Never throws into the caller: logs errors, retries up to 3 times with backoff,
 * respects user.emailNotifications for non-essential emails, and records the result in EmailLog.
 *
 * @param {Object} options
 * @param {string} options.to - Recipient email
 * @param {string} options.template - Template identifier
 * @param {Object} [options.data={}] - Template variables
 * @param {Object} [options.user=null] - Recipient user model instance or doc (optional)
 * @param {boolean} [options.isEssential=false] - If true, bypasses user notification preference
 * @param {number} [options.maxAttempts=3] - Maximum retry attempts
 * @param {number} [options.backoffMs=20] - Base backoff interval in ms
 * @param {Object} [options.adapter=null] - Injected adapter for this call
 * @returns {Promise<{ success: boolean, attempts: number, status: string, error?: string }>}
 */
export const send = async ({
  to,
  template,
  data = {},
  user = null,
  isEssential = false,
  maxAttempts = 3,
  backoffMs = 20,
  adapter = null,
}) => {
  try {
    if (!to || !template) {
      logger.warn({ to: hashEmail(to), template }, 'Skipping email dispatch: missing recipient or template');
      return { success: false, attempts: 0, status: 'failed', error: 'Missing to or template' };
    }

    // Resolve template renderer
    const renderer = templates[template];
    if (!renderer) {
      logger.error({ template }, 'Unknown email template requested');
      await EmailLog.create({
        to: hashEmail(to),
        template,
        status: 'failed',
        attempts: 1,
        error: `Unknown template: ${template}`,
        createdAt: now(),
      });
      return { success: false, attempts: 1, status: 'failed', error: `Unknown template: ${template}` };
    }

    // Check user preference for non-essential emails (essential like password_reset are NEVER skipped)
    if (!isEssential) {
      let recipientUser = user;
      if (!recipientUser && to) {
        recipientUser = await User.findOne({ email: to.trim().toLowerCase() }).select('emailNotifications');
      }

      if (recipientUser && recipientUser.emailNotifications === false) {
        logger.info(
          { to: hashEmail(to), template },
          'User opted out of email notifications; skipping non-essential email'
        );
        await EmailLog.create({
          to: hashEmail(to),
          template,
          status: 'skipped',
          attempts: 0,
          error: null,
          createdAt: now(),
        });
        return { success: true, attempts: 0, status: 'skipped' };
      }
    }

    // Render template (every variable is safely escaped within the template)
    const { subject, text, html } = renderer(data);

    // Active delivery adapter
    const activeAdapter = adapter || getAdapter();

    let attempts = 0;
    let lastError = null;
    let deliverySuccess = false;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      attempts = attempt;
      try {
        await activeAdapter.sendMail({
          to,
          subject,
          text,
          html,
        });
        deliverySuccess = true;
        break;
      } catch (err) {
        lastError = err;
        logger.warn(
          {
            attempt,
            maxAttempts,
            err: err.message,
            template,
            to: hashEmail(to),
          },
          'Email delivery attempt failed'
        );

        if (attempt < maxAttempts) {
          await sleep(backoffMs * Math.pow(2, attempt - 1));
        }
      }
    }

    const logEntry = await EmailLog.create({
      to: hashEmail(to),
      template,
      status: deliverySuccess ? 'sent' : 'failed',
      attempts,
      error: deliverySuccess ? null : (lastError?.message || 'Delivery failed'),
      createdAt: now(),
    });

    return {
      success: deliverySuccess,
      attempts,
      status: logEntry.status,
      error: deliverySuccess ? undefined : (lastError?.message || 'Delivery failed'),
    };
  } catch (unexpectedError) {
    logger.error(
      { err: unexpectedError.message, to: hashEmail(to), template },
      'Unexpected error in emailService.send; continuing safely'
    );
    return {
      success: false,
      attempts: 0,
      status: 'failed',
      error: unexpectedError.message,
    };
  }
};

export const emailService = {
  send,
  hashEmail,
  getAdapter,
  setCustomAdapter,
};

export default emailService;
