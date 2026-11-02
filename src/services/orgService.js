import { Organisation } from '../models/Organisation.js';
import auditService from './auditService.js';
import { AppError } from '../utils/errors.js';
import { emit, EVENTS } from '../utils/events.js';
import { paginate, pageResult } from '../utils/paginate.js';

/**
 * Creates an organisation for a requester. Only one organisation per requester is allowed.
 *
 * @param {string|import('mongoose').Types.ObjectId} ownerId
 * @param {Object} data
 * @returns {Promise<import('../models/Organisation.js').Organisation>}
 */
export const createOrganisation = async (ownerId, data) => {
  const existingOrg = await Organisation.findOne({ ownerId });
  if (existingOrg) {
    throw new AppError(409, 'DUPLICATE', 'Requester already has an organisation');
  }

  const org = await Organisation.create({
    ownerId,
    name: data.name.trim(),
    type: data.type,
    description: (data.description || '').trim(),
    contactEmail: data.contactEmail.toLowerCase().trim(),
    website: (data.website || '').trim(),
    status: 'pending',
    ratingAvg: 0,
    ratingCount: 0,
    verifiedBy: null,
    verifiedAt: null,
    rejectionReason: null,
  });

  return org;
};

/**
 * Retrieves the authenticated requester's organisation.
 *
 * @param {string|import('mongoose').Types.ObjectId} ownerId
 * @returns {Promise<import('../models/Organisation.js').Organisation>}
 */
export const getMyOrganisation = async (ownerId) => {
  const org = await Organisation.findOne({ ownerId });
  if (!org) {
    throw new AppError(404, 'ORG_NOT_FOUND', 'Organisation not found');
  }
  return org;
};

/**
 * Updates the authenticated requester's organisation.
 * Allowed while pending or rejected.
 * When rejected, editing moves status back to pending.
 * When verified, only description and website may be changed.
 *
 * @param {string|import('mongoose').Types.ObjectId} ownerId
 * @param {Object} updates
 * @returns {Promise<import('../models/Organisation.js').Organisation>}
 */
export const updateMyOrganisation = async (ownerId, updates) => {
  const org = await Organisation.findOne({ ownerId });
  if (!org) {
    throw new AppError(404, 'ORG_NOT_FOUND', 'Organisation not found');
  }

  if (org.status === 'verified') {
    // Verified organisations can only update description and website
    if (
      updates.name !== undefined ||
      updates.type !== undefined ||
      updates.contactEmail !== undefined
    ) {
      throw new AppError(
        400,
        'FIELD_RESTRICTION',
        'Verified organisations can only update description and website'
      );
    }

    if (updates.description !== undefined) {
      org.description = updates.description.trim();
    }
    if (updates.website !== undefined) {
      org.website = (updates.website || '').trim();
    }

    await org.save();
    return org;
  }

  // Pending or rejected: resubmitting a rejected organisation moves it back to pending
  if (org.status === 'rejected') {
    org.status = 'pending';
    org.rejectionReason = null;
    org.verifiedBy = null;
    org.verifiedAt = null;
  }

  if (updates.name !== undefined) {
    org.name = updates.name.trim();
  }
  if (updates.type !== undefined) {
    org.type = updates.type;
  }
  if (updates.description !== undefined) {
    org.description = updates.description.trim();
  }
  if (updates.contactEmail !== undefined) {
    org.contactEmail = updates.contactEmail.toLowerCase().trim();
  }
  if (updates.website !== undefined) {
    org.website = (updates.website || '').trim();
  }

  await org.save();
  return org;
};

/**
 * Lists organisations with optional status filter and pagination (moderators).
 *
 * @param {Object} query
 * @param {string} [query.status]
 * @param {number|string} [query.page]
 * @param {number|string} [query.limit]
 * @returns {Promise<{ items: Array, page: number, limit: number, total: number }>}
 */
export const listOrganisations = async (query = {}) => {
  const filter = {};
  if (query.status) {
    filter.status = query.status;
  }

  const { page, limit, skip } = paginate(query);

  const [items, total] = await Promise.all([
    Organisation.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Organisation.countDocuments(filter),
  ]);

  return pageResult(items, total, page, limit);
};

/**
 * Verifies or rejects an organisation (moderators).
 * Writes an audit log entry and emits org.verified or org.rejected.
 * Requesters cannot verify their own organisation.
 *
 * @param {string|import('mongoose').Types.ObjectId} orgId
 * @param {string|import('mongoose').Types.ObjectId} moderatorId
 * @param {Object} options
 * @param {'approve'|'reject'} options.decision
 * @param {string} [options.reason]
 * @returns {Promise<import('../models/Organisation.js').Organisation>}
 */
export const verifyOrganisation = async (orgId, moderatorId, { decision, reason }) => {
  const org = await Organisation.findById(orgId);
  if (!org) {
    throw new AppError(404, 'ORG_NOT_FOUND', 'Organisation not found');
  }

  // Requesters cannot verify themselves
  if (org.ownerId.toString() === moderatorId.toString()) {
    throw new AppError(403, 'CANNOT_VERIFY_SELF', 'Requesters cannot verify their own organisation');
  }

  if (decision === 'reject') {
    if (!reason || !reason.trim()) {
      throw new AppError(400, 'REASON_REQUIRED', 'A reason is required when rejecting an organisation');
    }

    org.status = 'rejected';
    org.rejectionReason = reason.trim();
    org.verifiedBy = null;
    org.verifiedAt = null;

    await org.save();

    await auditService.record(
      moderatorId,
      EVENTS.ORG_REJECTED,
      'Organisation',
      org._id,
      reason.trim(),
      { decision: 'reject' }
    );

    emit(EVENTS.ORG_REJECTED, {
      orgId: org._id.toString(),
      rejectedBy: moderatorId.toString(),
      reason: reason.trim(),
    });

    return org;
  }

  if (decision === 'approve') {
    org.status = 'verified';
    org.verifiedBy = moderatorId;
    org.verifiedAt = new Date();
    org.rejectionReason = null;

    await org.save();

    await auditService.record(
      moderatorId,
      EVENTS.ORG_VERIFIED,
      'Organisation',
      org._id,
      reason ? reason.trim() : null,
      { decision: 'approve' }
    );

    emit(EVENTS.ORG_VERIFIED, {
      orgId: org._id.toString(),
      verifiedBy: moderatorId.toString(),
    });

    return org;
  }

  throw new AppError(400, 'INVALID_DECISION', "Decision must be 'approve' or 'reject'");
};

export default {
  createOrganisation,
  getMyOrganisation,
  updateMyOrganisation,
  listOrganisations,
  verifyOrganisation,
};

