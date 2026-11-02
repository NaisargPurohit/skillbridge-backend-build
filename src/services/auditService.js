import { AuditLog } from '../models/AuditLog.js';

/**
 * Appends an entry to the immutable audit log.
 *
 * @param {string|import('mongoose').Types.ObjectId} actorId
 * @param {string} action
 * @param {string} targetType
 * @param {string|import('mongoose').Types.ObjectId} targetId
 * @param {string|null} [reason=null]
 * @param {Object} [meta={}]
 * @returns {Promise<import('../models/AuditLog.js').AuditLog>}
 */
export const record = async (actorId, action, targetType, targetId, reason = null, meta = {}) => {
  return await AuditLog.create({
    actorId,
    action,
    targetType,
    targetId,
    reason: reason || null,
    meta: meta || {},
  });
};

export const auditService = {
  record,
};

export default auditService;
