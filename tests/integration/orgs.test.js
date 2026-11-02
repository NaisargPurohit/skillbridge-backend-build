import request from 'supertest';
import mongoose from 'mongoose';
import express from 'express';
import cookieParser from 'cookie-parser';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { Organisation } from '../../src/models/Organisation.js';
import { AuditLog } from '../../src/models/AuditLog.js';
import { auditService } from '../../src/services/auditService.js';
import { authenticate } from '../../src/middleware/auth.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { requireVerifiedOrg } from '../../src/middleware/requireVerifiedOrg.js';
import { signToken } from '../../src/services/authService.js';
import { eventBus, EVENTS } from '../../src/utils/events.js';

describe('Integration: Organisations, Moderator Verification and Audit Log', () => {
  let mongoServer;
  let app;
  let customApp;
  let studentUser;
  let requesterUser;
  let secondRequesterUser;
  let moderatorUser;

  let studentToken;
  let requesterToken;
  let moderatorToken;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await mongoose.connect(uri);

    app = createApp();

    // Setup customApp to test requireVerifiedOrg middleware in isolation
    customApp = express();
    customApp.use(express.json());
    customApp.use(cookieParser());
    customApp.get(
      '/api/test-require-verified-org',
      authenticate,
      requireVerifiedOrg,
      (req, res) => {
        res.json({
          success: true,
          data: {
            attachedOrgId: req.organisation._id.toString(),
            attachedOrgName: req.org.name,
          },
        });
      }
    );
    customApp.use(errorHandler);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await Organisation.deleteMany({});
    await AuditLog.deleteMany({});
    await User.deleteMany({});

    studentUser = await User.create({
      name: 'Student One',
      email: 'student@campus.edu',
      passwordHash: 'dummyhash',
      role: 'student',
    });
    studentToken = signToken(studentUser);

    requesterUser = await User.create({
      name: 'Requester One',
      email: 'requester@campus.edu',
      passwordHash: 'dummyhash',
      role: 'requester',
    });
    requesterToken = signToken(requesterUser);

    secondRequesterUser = await User.create({
      name: 'Requester Two',
      email: 'requester2@campus.edu',
      passwordHash: 'dummyhash',
      role: 'requester',
    });

    moderatorUser = await User.create({
      name: 'Moderator One',
      email: 'mod@campus.edu',
      passwordHash: 'dummyhash',
      role: 'moderator',
    });
    moderatorToken = signToken(moderatorUser);
  });

  describe('1. Create Organisation (POST /api/orgs)', () => {
    test('requester can create organisation with valid data and default status pending', async () => {
      const res = await request(app)
        .post('/api/orgs')
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          name: 'Robotics Club',
          type: 'club',
          description: 'Official campus robotics club',
          contactEmail: 'robotics@campus.edu',
          website: 'https://robotics.campus.edu',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toMatchObject({
        name: 'Robotics Club',
        type: 'club',
        description: 'Official campus robotics club',
        contactEmail: 'robotics@campus.edu',
        website: 'https://robotics.campus.edu',
        status: 'pending',
        ratingAvg: 0,
        ratingCount: 0,
        verifiedBy: null,
        verifiedAt: null,
        rejectionReason: null,
      });
      expect(res.body.data.ownerId.toString()).toBe(requesterUser._id.toString());
    });

    test('non-requester role (e.g. student) cannot create organisation (403 FORBIDDEN)', async () => {
      const res = await request(app)
        .post('/api/orgs')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          name: 'Student Club',
          type: 'club',
          contactEmail: 'club@campus.edu',
        });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    test('unauthenticated request is blocked (401 UNAUTHORIZED)', async () => {
      const res = await request(app)
        .post('/api/orgs')
        .send({
          name: 'No Auth Club',
          type: 'club',
          contactEmail: 'club@campus.edu',
        });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    test('validation failure on invalid type, missing email, description > 600 chars, invalid website', async () => {
      const res = await request(app)
        .post('/api/orgs')
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          name: 'A', // min 2 chars
          type: 'unknown_type',
          contactEmail: 'not-an-email',
          website: 'not-a-url',
          description: 'x'.repeat(601),
        });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details.length).toBeGreaterThanOrEqual(4);
    });
  });

  describe('2. Duplicate Organisation Enforcement (409 DUPLICATE)', () => {
    test('requester cannot create more than one organisation', async () => {
      // First creation succeeds
      const firstRes = await request(app)
        .post('/api/orgs')
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          name: 'AI Research Lab',
          type: 'department',
          contactEmail: 'ai@campus.edu',
        });
      expect(firstRes.status).toBe(201);

      // Second creation returns 409 DUPLICATE
      const secondRes = await request(app)
        .post('/api/orgs')
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          name: 'Second Org Attempt',
          type: 'department',
          contactEmail: 'ai2@campus.edu',
        });

      expect(secondRes.status).toBe(409);
      expect(secondRes.body.error.code).toBe('DUPLICATE');
    });
  });

  describe('3. Ownership & Retrieval (GET /api/orgs/me)', () => {
    test('returns 404 ORG_NOT_FOUND if requester has not created an organisation', async () => {
      const res = await request(app)
        .get('/api/orgs/me')
        .set('Authorization', `Bearer ${requesterToken}`);

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('ORG_NOT_FOUND');
    });

    test('returns the organisation belonging to the authenticated requester', async () => {
      await Organisation.create({
        ownerId: requesterUser._id,
        name: 'Requester 1 Org',
        type: 'ngo',
        contactEmail: 'ngo@campus.edu',
      });

      await Organisation.create({
        ownerId: secondRequesterUser._id,
        name: 'Requester 2 Org',
        type: 'club',
        contactEmail: 'club2@campus.edu',
      });

      const res = await request(app)
        .get('/api/orgs/me')
        .set('Authorization', `Bearer ${requesterToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.name).toBe('Requester 1 Org');
      expect(res.body.data.ownerId.toString()).toBe(requesterUser._id.toString());
    });
  });

  describe('4. Moderator-Only Decisions & Verification (GET & PATCH /api/admin/orgs)', () => {
    test('non-moderators are rejected with 403 FORBIDDEN on moderator endpoints', async () => {
      const listRes = await request(app)
        .get('/api/admin/orgs')
        .set('Authorization', `Bearer ${requesterToken}`);
      expect(listRes.status).toBe(403);

      const verifyRes = await request(app)
        .patch(`/api/admin/orgs/${new mongoose.Types.ObjectId()}/verify`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ decision: 'approve' });
      expect(verifyRes.status).toBe(403);
    });

    test('moderator can list organisations with status filter and pagination', async () => {
      await Organisation.create({
        ownerId: requesterUser._id,
        name: 'Pending Org',
        type: 'club',
        contactEmail: 'pending@campus.edu',
        status: 'pending',
      });

      await Organisation.create({
        ownerId: secondRequesterUser._id,
        name: 'Verified Org',
        type: 'department',
        contactEmail: 'verified@campus.edu',
        status: 'verified',
      });

      // Filter by status=pending
      const pendingRes = await request(app)
        .get('/api/admin/orgs?status=pending')
        .set('Authorization', `Bearer ${moderatorToken}`);

      expect(pendingRes.status).toBe(200);
      expect(pendingRes.body.data.items).toHaveLength(1);
      expect(pendingRes.body.data.items[0].name).toBe('Pending Org');
      expect(pendingRes.body.data.total).toBe(1);

      // List all without status filter
      const allRes = await request(app)
        .get('/api/admin/orgs')
        .set('Authorization', `Bearer ${moderatorToken}`);

      expect(allRes.status).toBe(200);
      expect(allRes.body.data.items).toHaveLength(2);
      expect(allRes.body.data.total).toBe(2);
    });

    test('moderator can approve organisation: updates status, sets verifiedBy and verifiedAt', async () => {
      const org = await Organisation.create({
        ownerId: requesterUser._id,
        name: 'To Approve Org',
        type: 'ngo',
        contactEmail: 'ngo@campus.edu',
        status: 'pending',
      });

      let eventPayload = null;
      const listener = (payload) => {
        eventPayload = payload;
      };
      eventBus.on(EVENTS.ORG_VERIFIED, listener);

      const res = await request(app)
        .patch(`/api/admin/orgs/${org._id}/verify`)
        .set('Authorization', `Bearer ${moderatorToken}`)
        .send({ decision: 'approve' });

      eventBus.off(EVENTS.ORG_VERIFIED, listener);

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('verified');
      expect(res.body.data.verifiedBy.toString()).toBe(moderatorUser._id.toString());
      expect(res.body.data.verifiedAt).toBeTruthy();
      expect(res.body.data.rejectionReason).toBeNull();

      expect(eventPayload).toMatchObject({
        orgId: org._id.toString(),
        verifiedBy: moderatorUser._id.toString(),
      });
    });

    test('requesters cannot verify their own organisation even if they have moderator role', async () => {
      // Create a user that is a moderator and also owns an organisation
      const dualUser = await User.create({
        name: 'Dual Role User',
        email: 'dual@campus.edu',
        passwordHash: 'dummyhash',
        role: 'moderator',
      });
      const dualToken = signToken(dualUser);

      const org = await Organisation.create({
        ownerId: dualUser._id,
        name: 'Self Verification Attempt Org',
        type: 'club',
        contactEmail: 'self@campus.edu',
      });

      const res = await request(app)
        .patch(`/api/admin/orgs/${org._id}/verify`)
        .set('Authorization', `Bearer ${dualToken}`)
        .send({ decision: 'approve' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('CANNOT_VERIFY_SELF');
    });
  });

  describe('5. Reject Needs Reason', () => {
    test('rejecting without reason returns 400 VALIDATION_ERROR', async () => {
      const org = await Organisation.create({
        ownerId: requesterUser._id,
        name: 'Org To Reject Without Reason',
        type: 'club',
        contactEmail: 'reject@campus.edu',
      });

      const res = await request(app)
        .patch(`/api/admin/orgs/${org._id}/verify`)
        .set('Authorization', `Bearer ${moderatorToken}`)
        .send({ decision: 'reject' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    test('rejecting with reason succeeds, updates status and sets rejectionReason', async () => {
      const org = await Organisation.create({
        ownerId: requesterUser._id,
        name: 'Org To Reject With Reason',
        type: 'club',
        contactEmail: 'reject@campus.edu',
      });

      let eventPayload = null;
      const listener = (payload) => {
        eventPayload = payload;
      };
      eventBus.on(EVENTS.ORG_REJECTED, listener);

      const res = await request(app)
        .patch(`/api/admin/orgs/${org._id}/verify`)
        .set('Authorization', `Bearer ${moderatorToken}`)
        .send({ decision: 'reject', reason: 'Insufficient campus registration documentation' });

      eventBus.off(EVENTS.ORG_REJECTED, listener);

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('rejected');
      expect(res.body.data.rejectionReason).toBe('Insufficient campus registration documentation');
      expect(res.body.data.verifiedBy).toBeNull();
      expect(res.body.data.verifiedAt).toBeNull();

      expect(eventPayload).toMatchObject({
        orgId: org._id.toString(),
        rejectedBy: moderatorUser._id.toString(),
        reason: 'Insufficient campus registration documentation',
      });
    });
  });

  describe('6. Audit Entry Written & Append-Only Log', () => {
    test('moderator verification writes an immutable audit entry', async () => {
      const org = await Organisation.create({
        ownerId: requesterUser._id,
        name: 'Audit Test Org',
        type: 'department',
        contactEmail: 'audit@campus.edu',
      });

      await request(app)
        .patch(`/api/admin/orgs/${org._id}/verify`)
        .set('Authorization', `Bearer ${moderatorToken}`)
        .send({ decision: 'approve' });

      const auditEntries = await AuditLog.find({ targetId: org._id });
      expect(auditEntries).toHaveLength(1);
      expect(auditEntries[0]).toMatchObject({
        actorId: moderatorUser._id,
        action: EVENTS.ORG_VERIFIED,
        targetType: 'Organisation',
        targetId: org._id,
      });

      // Attempting to modify or delete the audit entry must be blocked
      const auditDoc = auditEntries[0];
      await expect(AuditLog.updateOne({ _id: auditDoc._id }, { action: 'hacked' })).rejects.toThrow();
      await expect(AuditLog.deleteOne({ _id: auditDoc._id })).rejects.toThrow();
    });

    test('auditService.record creates log entry directly', async () => {
      const entry = await auditService.record(
        moderatorUser._id,
        'custom.action',
        'Organisation',
        new mongoose.Types.ObjectId(),
        'Audit note',
        { flag: true }
      );

      expect(entry._id).toBeTruthy();
      expect(entry.action).toBe('custom.action');
      expect(entry.reason).toBe('Audit note');
      expect(entry.meta).toEqual({ flag: true });
    });
  });

  describe('7. Verified-Only Fields Restriction & Resubmission (PUT /api/orgs/me)', () => {
    test('verified organisation CAN change description and website', async () => {
      await Organisation.create({
        ownerId: requesterUser._id,
        name: 'Verified Org',
        type: 'department',
        description: 'Original description',
        contactEmail: 'verified@campus.edu',
        website: 'https://original.org',
        status: 'verified',
        verifiedBy: moderatorUser._id,
        verifiedAt: new Date(),
      });

      const res = await request(app)
        .put('/api/orgs/me')
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          description: 'Updated allowed description',
          website: 'https://updated.org',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.description).toBe('Updated allowed description');
      expect(res.body.data.website).toBe('https://updated.org');
      expect(res.body.data.status).toBe('verified');
    });

    test('verified organisation CANNOT change name, type, or contactEmail (400 FIELD_RESTRICTION)', async () => {
      await Organisation.create({
        ownerId: requesterUser._id,
        name: 'Verified Org Locked',
        type: 'department',
        contactEmail: 'verified@campus.edu',
        status: 'verified',
      });

      const res = await request(app)
        .put('/api/orgs/me')
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          name: 'New Name Attempt',
        });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('FIELD_RESTRICTION');
    });

    test('rejected organisation can resubmit by editing, moving status back to pending and clearing rejectionReason', async () => {
      await Organisation.create({
        ownerId: requesterUser._id,
        name: 'Rejected Org',
        type: 'ngo',
        description: 'Needs fix',
        contactEmail: 'rejected@campus.edu',
        status: 'rejected',
        rejectionReason: 'Missing registration certificate',
      });

      const res = await request(app)
        .put('/api/orgs/me')
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          name: 'Resubmitted Org',
          description: 'Updated with official campus details',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('pending');
      expect(res.body.data.name).toBe('Resubmitted Org');
      expect(res.body.data.description).toBe('Updated with official campus details');
      expect(res.body.data.rejectionReason).toBeNull();
      expect(res.body.data.verifiedBy).toBeNull();
      expect(res.body.data.verifiedAt).toBeNull();
    });
  });

  describe('8. requireVerifiedOrg Middleware Behaviour', () => {
    test('succeeds and attaches req.organisation and req.org when user has verified organisation', async () => {
      await Organisation.create({
        ownerId: requesterUser._id,
        name: 'Fully Verified Org',
        type: 'department',
        contactEmail: 'verified@campus.edu',
        status: 'verified',
        verifiedBy: moderatorUser._id,
        verifiedAt: new Date(),
      });

      const res = await request(customApp)
        .get('/api/test-require-verified-org')
        .set('Authorization', `Bearer ${requesterToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.attachedOrgName).toBe('Fully Verified Org');
    });

    test('returns 403 ORG_NOT_VERIFIED when user has no organisation', async () => {
      const res = await request(customApp)
        .get('/api/test-require-verified-org')
        .set('Authorization', `Bearer ${requesterToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('ORG_NOT_VERIFIED');
    });

    test('returns 403 ORG_NOT_VERIFIED when organisation status is pending', async () => {
      await Organisation.create({
        ownerId: requesterUser._id,
        name: 'Pending Org',
        type: 'department',
        contactEmail: 'pending@campus.edu',
        status: 'pending',
      });

      const res = await request(customApp)
        .get('/api/test-require-verified-org')
        .set('Authorization', `Bearer ${requesterToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('ORG_NOT_VERIFIED');
    });

    test('returns 403 ORG_NOT_VERIFIED when organisation status is rejected', async () => {
      await Organisation.create({
        ownerId: requesterUser._id,
        name: 'Rejected Org',
        type: 'department',
        contactEmail: 'rejected@campus.edu',
        status: 'rejected',
        rejectionReason: 'Invalid info',
      });

      const res = await request(customApp)
        .get('/api/test-require-verified-org')
        .set('Authorization', `Bearer ${requesterToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('ORG_NOT_VERIFIED');
    });
  });
});
