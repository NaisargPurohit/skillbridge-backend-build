import { jest } from '@jest/globals';
import { RETENTION, RETENTION_DESCRIPTIONS } from '../../src/config/retention.js';
import { checkRetentionIndexes } from '../../src/services/privacyService.js';
import { ProfileView } from '../../src/models/ProfileView.js';
import { ChatSession } from '../../src/models/ChatSession.js';
import { Notification } from '../../src/models/Notification.js';
import { EmailLog } from '../../src/models/EmailLog.js';
import { LlmUsage } from '../../src/models/LlmUsage.js';
import { AuditLog } from '../../src/models/AuditLog.js';

describe('Unit: Retention Configuration & Startup Check', () => {
  it('RETENTION holds every retention number in days as specified', () => {
    expect(RETENTION.profileViews).toBe(30);
    expect(RETENTION.chatSessions).toBe(90);
    expect(RETENTION.notifications).toBe(60);
    expect(RETENTION.emailLogs).toBe(90);
    expect(RETENTION.llmUsage).toBe(180);
    expect(RETENTION.auditLog).toBe(365);

    expect(RETENTION.PROFILE_VIEWS_DAYS).toBe(30);
    expect(RETENTION.CHAT_SESSIONS_DAYS).toBe(90);
    expect(RETENTION.NOTIFICATIONS_DAYS).toBe(60);
    expect(RETENTION.EMAIL_LOGS_DAYS).toBe(90);
    expect(RETENTION.LLM_USAGE_DAYS).toBe(180);
    expect(RETENTION.AUDIT_LOG_DAYS).toBe(365);
  });

  it('RETENTION contains matching second calculations for TTL indexes', () => {
    expect(RETENTION.PROFILE_VIEWS_SECONDS).toBe(30 * 86400);
    expect(RETENTION.CHAT_SESSIONS_SECONDS).toBe(90 * 86400);
    expect(RETENTION.NOTIFICATIONS_SECONDS).toBe(60 * 86400);
    expect(RETENTION.EMAIL_LOGS_SECONDS).toBe(90 * 86400);
    expect(RETENTION.LLM_USAGE_SECONDS).toBe(180 * 86400);
    expect(RETENTION.AUDIT_LOG_SECONDS).toBe(365 * 86400);
  });

  it('TTL indexes on all 6 models match the retention config', () => {
    const models = [
      { model: ProfileView, expectedSeconds: RETENTION.PROFILE_VIEWS_SECONDS },
      { model: ChatSession, expectedSeconds: RETENTION.CHAT_SESSIONS_SECONDS },
      { model: Notification, expectedSeconds: RETENTION.NOTIFICATIONS_SECONDS },
      { model: EmailLog, expectedSeconds: RETENTION.EMAIL_LOGS_SECONDS },
      { model: LlmUsage, expectedSeconds: RETENTION.LLM_USAGE_SECONDS },
      { model: AuditLog, expectedSeconds: RETENTION.AUDIT_LOG_SECONDS },
    ];

    for (const { model, expectedSeconds } of models) {
      const indexes = model.schema.indexes();
      const ttlIndex = indexes.find(
        ([, opts]) => opts && typeof opts.expireAfterSeconds === 'number'
      );

      expect(ttlIndex).toBeDefined();
      expect(ttlIndex[1].expireAfterSeconds).toBe(expectedSeconds);
    }
  });

  it('checkRetentionIndexes succeeds with no warnings when all TTL indexes match', () => {
    const mockWarn = jest.fn();
    const mockLogger = { warn: mockWarn, info: jest.fn() };

    const results = checkRetentionIndexes(mockLogger);

    expect(results).toHaveLength(6);
    expect(results.every((r) => r.match === true)).toBe(true);
    expect(mockWarn).not.toHaveBeenCalled();
  });

  it('checkRetentionIndexes logs a warning if a model has a missing or mismatched TTL index', () => {
    const mockWarn = jest.fn();
    const mockLogger = { warn: mockWarn, info: jest.fn() };

    // Temporarily mutate a schema's indexes array to simulate mismatch
    const origIndexes = AuditLog.schema.indexes;
    try {
      AuditLog.schema.indexes = () => [
        [{ createdAt: 1 }, { expireAfterSeconds: 12345 }],
      ];

      const results = checkRetentionIndexes(mockLogger);
      const auditResult = results.find((r) => r.model === 'AuditLog');

      expect(auditResult).toBeDefined();
      expect(auditResult.match).toBe(false);
      expect(auditResult.reason).toBe('ttl_mismatch');
      expect(mockWarn).toHaveBeenCalledWith(
        expect.objectContaining({
          model: 'AuditLog',
          expectedSeconds: RETENTION.AUDIT_LOG_SECONDS,
          actualSeconds: 12345,
        }),
        expect.stringContaining('does not match retention config')
      );
    } finally {
      AuditLog.schema.indexes = origIndexes;
    }
  });

  it('RETENTION_DESCRIPTIONS provides plain language descriptions for every category', () => {
    const keys = ['profileViews', 'chatSessions', 'notifications', 'emailLogs', 'llmUsage', 'auditLog'];
    for (const key of keys) {
      expect(RETENTION_DESCRIPTIONS[key]).toBeDefined();
      expect(RETENTION_DESCRIPTIONS[key].days).toBe(RETENTION[key]);
      expect(typeof RETENTION_DESCRIPTIONS[key].description).toBe('string');
      expect(RETENTION_DESCRIPTIONS[key].description.length).toBeGreaterThan(10);
    }
  });
});
