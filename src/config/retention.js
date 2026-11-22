export const RETENTION = Object.freeze({
  // Retention in days
  PROFILE_VIEWS_DAYS: 30,
  CHAT_SESSIONS_DAYS: 90,
  NOTIFICATIONS_DAYS: 60,
  EMAIL_LOGS_DAYS: 90,
  LLM_USAGE_DAYS: 180,
  AUDIT_LOG_DAYS: 365,

  // Retention in seconds (for TTL indexes)
  PROFILE_VIEWS_SECONDS: 30 * 24 * 60 * 60,
  CHAT_SESSIONS_SECONDS: 90 * 24 * 60 * 60,
  NOTIFICATIONS_SECONDS: 60 * 24 * 60 * 60,
  EMAIL_LOGS_SECONDS: 90 * 24 * 60 * 60,
  LLM_USAGE_SECONDS: 180 * 24 * 60 * 60,
  AUDIT_LOG_SECONDS: 365 * 24 * 60 * 60,

  // Property mapping
  profileViews: 30,
  chatSessions: 90,
  notifications: 60,
  emailLogs: 90,
  llmUsage: 180,
  auditLog: 365,
});

export const RETENTION_DESCRIPTIONS = Object.freeze({
  profileViews: {
    category: 'Profile views',
    days: 30,
    description: 'Profile view insights are retained for 30 days to protect student and requester privacy.',
  },
  chatSessions: {
    category: 'Chat sessions',
    days: 90,
    description: 'Help chatbot conversation history is retained for 90 days to provide contextual follow-up assistance.',
  },
  notifications: {
    category: 'Notifications',
    days: 60,
    description: 'User in-app notifications are retained for 60 days before being automatically purged.',
  },
  emailLogs: {
    category: 'Email logs',
    days: 90,
    description: 'Transactional email delivery metadata is retained for 90 days for troubleshooting and deliverability auditing.',
  },
  llmUsage: {
    category: 'LLM usage',
    days: 180,
    description: 'AI usage logs, token counts, and cost metrics are retained for 180 days for capacity planning.',
  },
  auditLog: {
    category: 'Audit log',
    days: 365,
    description: 'Platform administrative actions and moderation audit trail entries are retained for 365 days for regulatory compliance.',
  },
});

export default RETENTION;
