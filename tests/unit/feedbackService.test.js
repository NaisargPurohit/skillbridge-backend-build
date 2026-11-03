import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import {
  STUDENT_RATING_DIMENSIONS,
  REQUESTER_RATING_DIMENSIONS,
  computeOverallRating,
  isValidFeedbackTag,
} from '../../src/config/feedbackTags.js';
import {
  formatFeedback,
  updateStudentRating,
  updateOrganisationRating,
} from '../../src/services/feedbackService.js';
import { StudentProfile } from '../../src/models/StudentProfile.js';
import { Organisation } from '../../src/models/Organisation.js';
import { User } from '../../src/models/User.js';

describe('Unit: Feedback Configuration and Running Average Maths', () => {
  let mongoServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  afterEach(async () => {
    const collections = mongoose.connection.collections;
    for (const key of Object.keys(collections)) {
      await collections[key].deleteMany({});
    }
  });

  describe('1. Overall Rating Calculation and Dimensions', () => {
    test('computes overall average rounded to 1 decimal place', () => {
      expect(computeOverallRating({ clarity: 5, responsiveness: 4, fairness: 5 })).toBe(4.7);
      expect(computeOverallRating({ clarity: 5, responsiveness: 4, fairness: 4 })).toBe(4.3);
      expect(computeOverallRating({ quality: 5, communication: 5, timeliness: 5 })).toBe(5.0);
      expect(computeOverallRating({ quality: 4, communication: 4, timeliness: 4 })).toBe(4.0);
      expect(computeOverallRating({ quality: 1, communication: 2, timeliness: 3 })).toBe(2.0);
      expect(computeOverallRating({})).toBe(0);
    });

    test('validates student and requester dimensions vocabulary', () => {
      expect(STUDENT_RATING_DIMENSIONS).toEqual(['clarity', 'responsiveness', 'fairness']);
      expect(REQUESTER_RATING_DIMENSIONS).toEqual(['quality', 'communication', 'timeliness']);
    });

    test('validates feedback tags vocabulary', () => {
      expect(isValidFeedbackTag('clear_requirements')).toBe(true);
      expect(isValidFeedbackTag('high_quality_work')).toBe(true);
      expect(isValidFeedbackTag('prompt_feedback')).toBe(true);
      expect(isValidFeedbackTag('not_a_real_tag')).toBe(false);
    });
  });

  describe('2. Running Average Maths Over Several Reviews', () => {
    test('StudentProfile: running average updates accurately over 4 consecutive reviews without re-scan', async () => {
      const studentUser = await User.create({
        name: 'Alice Student',
        email: 'student_unit@skillbridge.edu',
        passwordHash: 'hash123456789012',
        role: 'student',
      });

      const profile = await StudentProfile.create({
        userId: studentUser._id,
        bio: 'Student test bio long enough for tests',
      });

      expect(profile.ratingAvg).toBe(0);
      expect(profile.ratingCount).toBe(0);

      // Review 1: 4.7
      const p1 = await updateStudentRating(studentUser._id, 4.7);
      expect(p1.ratingCount).toBe(1);
      expect(p1.ratingAvg).toBe(4.7);

      // Review 2: 4.3 -> (4.7 * 1 + 4.3) / 2 = 9.0 / 2 = 4.5
      const p2 = await updateStudentRating(studentUser._id, 4.3);
      expect(p2.ratingCount).toBe(2);
      expect(p2.ratingAvg).toBe(4.5);

      // Review 3: 5.0 -> (4.5 * 2 + 5.0) / 3 = 14.0 / 3 = 4.666... -> 4.7
      const p3 = await updateStudentRating(studentUser._id, 5.0);
      expect(p3.ratingCount).toBe(3);
      expect(p3.ratingAvg).toBe(4.7);

      // Review 4: 3.5 -> (4.7 * 3 + 3.5) / 4 = 17.6 / 4 = 4.4
      const p4 = await updateStudentRating(studentUser._id, 3.5);
      expect(p4.ratingCount).toBe(4);
      expect(p4.ratingAvg).toBe(4.4);
    });

    test('Organisation: running average updates accurately over 3 consecutive reviews without re-scan', async () => {
      const requesterUser = await User.create({
        name: 'Bob Requester',
        email: 'requester_unit@skillbridge.edu',
        passwordHash: 'hash123456789012',
        role: 'requester',
      });

      const org = await Organisation.create({
        ownerId: requesterUser._id,
        name: 'Unit Test Robotics Club',
        type: 'club',
        contactEmail: 'robotics@skillbridge.edu',
        status: 'verified',
      });

      expect(org.ratingAvg).toBe(0);
      expect(org.ratingCount).toBe(0);

      // Review 1: 5.0
      const o1 = await updateOrganisationRating(org._id, 5.0);
      expect(o1.ratingCount).toBe(1);
      expect(o1.ratingAvg).toBe(5.0);

      // Review 2: 4.0 -> (5.0 * 1 + 4.0) / 2 = 4.5
      const o2 = await updateOrganisationRating(org._id, 4.0);
      expect(o2.ratingCount).toBe(2);
      expect(o2.ratingAvg).toBe(4.5);

      // Review 3: 3.0 -> (4.5 * 2 + 3.0) / 3 = 12.0 / 3 = 4.0
      const o3 = await updateOrganisationRating(org._id, 3.0);
      expect(o3.ratingCount).toBe(3);
      expect(o3.ratingAvg).toBe(4.0);
    });
  });

  describe('3. formatFeedback Helper', () => {
    test('formats null doc safely and formats valid feedback doc', () => {
      expect(formatFeedback(null)).toBeNull();

      const mockId = new mongoose.Types.ObjectId();
      const mockProject = new mongoose.Types.ObjectId();
      const mockFrom = new mongoose.Types.ObjectId();
      const mockTo = new mongoose.Types.ObjectId();
      const mockDate = new Date();

      const formatted = formatFeedback({
        _id: mockId,
        projectId: mockProject,
        fromUserId: mockFrom,
        toUserId: mockTo,
        fromRole: 'student',
        ratings: { clarity: 5, responsiveness: 5, fairness: 5 },
        overall: 5.0,
        tags: ['clear_requirements'],
        comment: 'Great task',
        revealAt: mockDate,
        revealedAt: null,
        createdAt: mockDate,
      });

      expect(formatted.id).toBe(mockId.toString());
      expect(formatted.projectId).toBe(mockProject.toString());
      expect(formatted.fromUserId).toBe(mockFrom.toString());
      expect(formatted.toUserId).toBe(mockTo.toString());
      expect(formatted.fromRole).toBe('student');
      expect(formatted.overall).toBe(5.0);
      expect(formatted.revealedAt).toBeNull();
    });
  });
});
