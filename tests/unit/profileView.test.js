import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { ProfileView } from '../../src/models/ProfileView.js';
import { RETENTION } from '../../src/config/retention.js';
import { deleteProfileViewsForStudent } from '../../src/services/insightService.js';

describe('Unit: ProfileView Model & Retention Index', () => {
  let mongoServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    await ProfileView.init();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  it('has a TTL index on viewedAt with configured retention period', () => {
    const indexes = ProfileView.schema.indexes();

    const ttlIndex = indexes.find(
      ([fields, options]) => fields.viewedAt === 1 && options && options.expireAfterSeconds !== undefined
    );

    expect(ttlIndex).toBeDefined();
    expect(ttlIndex[1].expireAfterSeconds).toBe(RETENTION.PROFILE_VIEWS_SECONDS);
    expect(RETENTION.PROFILE_VIEWS_DAYS).toBe(30);
  });

  it('has a unique compound index on (studentId, viewerOrgId, day)', () => {
    const indexes = ProfileView.schema.indexes();

    const uniqueOrgDayIndex = indexes.find(
      ([fields, options]) =>
        fields.studentId === 1 &&
        fields.viewerOrgId === 1 &&
        fields.day === 1 &&
        options &&
        options.unique === true
    );

    expect(uniqueOrgDayIndex).toBeDefined();
  });

  it('deleteProfileViewsForStudent deletes all views for a given student', async () => {
    const studentId = new mongoose.Types.ObjectId();
    const otherStudentId = new mongoose.Types.ObjectId();

    await ProfileView.create([
      {
        studentId,
        viewerId: new mongoose.Types.ObjectId(),
        viewerOrgId: new mongoose.Types.ObjectId(),
        viewerOrgName: 'Org A',
        source: 'direct',
        day: '2026-11-20',
      },
      {
        studentId,
        viewerId: new mongoose.Types.ObjectId(),
        viewerOrgId: new mongoose.Types.ObjectId(),
        viewerOrgName: 'Org B',
        source: 'application',
        day: '2026-11-21',
      },
      {
        studentId: otherStudentId,
        viewerId: new mongoose.Types.ObjectId(),
        viewerOrgId: new mongoose.Types.ObjectId(),
        viewerOrgName: 'Org C',
        source: 'direct',
        day: '2026-11-20',
      },
    ]);

    const deleted = await deleteProfileViewsForStudent(studentId);
    expect(deleted).toBe(2);

    const remaining = await ProfileView.countDocuments({ studentId });
    expect(remaining).toBe(0);

    const otherRemaining = await ProfileView.countDocuments({ studentId: otherStudentId });
    expect(otherRemaining).toBe(1);
  });
});

