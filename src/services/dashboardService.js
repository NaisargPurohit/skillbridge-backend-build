import mongoose from 'mongoose';
import { Project } from '../models/Project.js';
import { Application } from '../models/Application.js';
import { Feedback } from '../models/Feedback.js';
import { Notification } from '../models/Notification.js';
import { Organisation } from '../models/Organisation.js';
import { getStreak } from './activityService.js';
import { now } from '../utils/time.js';

const ALL_STATUSES = ['Draft', 'Published', 'Assigned', 'Submitted', 'Revision', 'Accepted', 'Closed'];

/**
 * Aggregates student dashboard metrics in parallel O(1) queries.
 *
 * @param {Object} user - Authenticated student user
 * @param {Date|string|number} [clockNow=null] - Optional injected clock
 * @returns {Promise<Object>} Student dashboard aggregate data
 */
export const getStudentDashboard = async (user, clockNow = null) => {
  const currentTime = clockNow instanceof Date ? clockNow : (clockNow ? new Date(clockNow) : now());
  const userObjectId = new mongoose.Types.ObjectId(user._id || user.id);
  const sevenDaysLater = new Date(currentTime.getTime() + 7 * 24 * 60 * 60 * 1000);

  const [
    streak,
    activeTasksDocs,
    recentApplicationsDocs,
    upcomingDeadlinesDocs,
    unreadNotifications,
    recentFeedbackDocs,
    feedbackToGiveDocs,
  ] = await Promise.all([
    // 1. Streak metrics
    getStreak(userObjectId, currentTime),

    // 2. Active tasks (Assigned, Submitted, Revision)
    Project.find({
      $or: [{ assignedTo: userObjectId }, { team: userObjectId }],
      status: { $in: ['Assigned', 'Submitted', 'Revision'] },
      removed: { $ne: true },
    })
      .select('_id scopeCard.title status scopeCard.dueDate')
      .lean(),

    // 3. Recent applications (latest 10 with status and task title)
    Application.aggregate([
      { $match: { studentId: userObjectId } },
      { $sort: { createdAt: -1 } },
      { $limit: 10 },
      {
        $lookup: {
          from: 'projects',
          localField: 'projectId',
          foreignField: '_id',
          as: 'project',
        },
      },
      { $unwind: { path: '$project', preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 1,
          status: 1,
          projectId: 1,
          createdAt: 1,
          taskTitle: '$project.scopeCard.title',
        },
      },
    ]),

    // 4. Upcoming deadlines (due within 7 days from now)
    Project.find({
      $or: [{ assignedTo: userObjectId }, { team: userObjectId }],
      status: { $in: ['Assigned', 'Submitted', 'Revision'] },
      removed: { $ne: true },
      'scopeCard.dueDate': { $gte: currentTime, $lte: sevenDaysLater },
    })
      .select('_id scopeCard.title status scopeCard.dueDate')
      .sort({ 'scopeCard.dueDate': 1 })
      .lean(),

    // 5. Unread notifications count
    Notification.countDocuments({
      userId: userObjectId,
      readAt: null,
    }),

    // 6. Recent feedback (latest 3 REVEALED reviews received)
    Feedback.find({
      toUserId: userObjectId,
      revealedAt: { $ne: null },
    })
      .sort({ revealedAt: -1, createdAt: -1 })
      .limit(3)
      .lean(),

    // 7. Feedback to give (Accepted tasks where student has not reviewed yet)
    Project.aggregate([
      {
        $match: {
          assignedTo: userObjectId,
          status: 'Accepted',
          removed: { $ne: true },
        },
      },
      {
        $lookup: {
          from: 'feedbacks',
          let: { pId: '$_id' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$projectId', '$$pId'] },
                    { $eq: ['$fromUserId', userObjectId] },
                  ],
                },
              },
            },
          ],
          as: 'myFeedback',
        },
      },
      { $match: { myFeedback: { $size: 0 } } },
      {
        $project: {
          _id: 1,
          title: '$scopeCard.title',
          status: 1,
          acceptedAt: 1,
        },
      },
    ]),
  ]);

  const activeTasks = activeTasksDocs.map((t) => ({
    id: t._id.toString(),
    title: t.scopeCard?.title || '',
    status: t.status,
    dueDate: t.scopeCard?.dueDate || null,
  }));

  const recentApplications = recentApplicationsDocs.map((a) => ({
    id: a._id.toString(),
    projectId: a.projectId?.toString() || null,
    status: a.status,
    taskTitle: a.taskTitle || '',
    createdAt: a.createdAt,
  }));

  const upcomingDeadlines = upcomingDeadlinesDocs.map((t) => ({
    id: t._id.toString(),
    title: t.scopeCard?.title || '',
    status: t.status,
    dueDate: t.scopeCard?.dueDate || null,
  }));

  const recentFeedback = recentFeedbackDocs.map((f) => ({
    id: f._id.toString(),
    projectId: f.projectId?.toString(),
    fromRole: f.fromRole,
    overall: f.overall,
    ratings: f.ratings,
    tags: f.tags || [],
    comment: f.comment || '',
    revealedAt: f.revealedAt,
  }));

  const feedbackToGive = feedbackToGiveDocs.map((t) => ({
    id: t._id.toString(),
    title: t.title || '',
    status: t.status,
    acceptedAt: t.acceptedAt || null,
  }));

  const balance = user.coinBalance !== undefined ? user.coinBalance : 0;

  return {
    wallet: { balance },
    walletBalance: balance,
    streak,
    activeTasks,
    recentApplications,
    upcomingDeadlines,
    unreadNotifications,
    unreadNotificationsCount: unreadNotifications,
    recentFeedback,
    feedbackToGive,
  };
};

/**
 * Aggregates requester dashboard metrics in parallel O(1) queries.
 *
 * @param {Object} user - Authenticated requester user
 * @param {Date|string|number} [clockNow=null] - Optional injected clock
 * @returns {Promise<Object>} Requester dashboard aggregate data
 */
export const getRequesterDashboard = async (user) => {
  const userObjectId = new mongoose.Types.ObjectId(user._id || user.id);

  const [
    statusCountsRaw,
    publishedTasksDocs,
    reviewQueueDocs,
    feedbackToGiveDocs,
    organisationDoc,
  ] = await Promise.all([
    // 1. Task counts by status
    Project.aggregate([
      {
        $match: {
          createdBy: userObjectId,
          removed: { $ne: true },
        },
      },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
        },
      },
    ]),

    // 2. Published tasks with applicant count for each
    Project.aggregate([
      {
        $match: {
          createdBy: userObjectId,
          status: 'Published',
          removed: { $ne: true },
        },
      },
      {
        $lookup: {
          from: 'applications',
          localField: '_id',
          foreignField: 'projectId',
          as: 'applications',
        },
      },
      {
        $project: {
          _id: 1,
          title: '$scopeCard.title',
          status: 1,
          dueDate: '$scopeCard.dueDate',
          applicantCount: { $size: '$applications' },
        },
      },
      { $sort: { dueDate: 1, _id: -1 } },
    ]),

    // 3. Review queue (tasks in Submitted with the latest submission id)
    Project.aggregate([
      {
        $match: {
          createdBy: userObjectId,
          status: 'Submitted',
          removed: { $ne: true },
        },
      },
      {
        $lookup: {
          from: 'submissions',
          let: { pId: '$_id' },
          pipeline: [
            { $match: { $expr: { $eq: ['$projectId', '$$pId'] } } },
            { $sort: { revisionNo: -1 } },
            { $limit: 1 },
          ],
          as: 'latestSubmission',
        },
      },
      {
        $project: {
          _id: 1,
          title: '$scopeCard.title',
          status: 1,
          dueDate: '$scopeCard.dueDate',
          latestSubmission: { $arrayElemAt: ['$latestSubmission', 0] },
        },
      },
      { $sort: { dueDate: 1, _id: -1 } },
    ]),

    // 4. Feedback to give (Accepted tasks where requester has not reviewed yet)
    Project.aggregate([
      {
        $match: {
          createdBy: userObjectId,
          status: 'Accepted',
          removed: { $ne: true },
        },
      },
      {
        $lookup: {
          from: 'feedbacks',
          let: { pId: '$_id' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$projectId', '$$pId'] },
                    { $eq: ['$fromUserId', userObjectId] },
                  ],
                },
              },
            },
          ],
          as: 'myFeedback',
        },
      },
      { $match: { myFeedback: { $size: 0 } } },
      {
        $project: {
          _id: 1,
          title: '$scopeCard.title',
          status: 1,
          acceptedAt: 1,
        },
      },
      { $sort: { acceptedAt: -1, _id: -1 } },
    ]),

    // 5. Organisation status and rating
    Organisation.findOne({ ownerId: userObjectId })
      .select('_id name status ratingAvg ratingCount')
      .lean(),
  ]);

  // Build task counts object with all statuses defaulted to 0
  const taskCounts = {};
  for (const status of ALL_STATUSES) {
    taskCounts[status] = 0;
  }
  for (const entry of statusCountsRaw) {
    if (entry._id && taskCounts[entry._id] !== undefined) {
      taskCounts[entry._id] = entry.count;
    }
  }

  const publishedTasks = publishedTasksDocs.map((t) => ({
    id: t._id.toString(),
    title: t.title || '',
    status: t.status,
    dueDate: t.dueDate || null,
    applicantCount: t.applicantCount || 0,
  }));

  const reviewQueue = reviewQueueDocs.map((t) => ({
    id: t._id.toString(),
    title: t.title || '',
    status: t.status,
    dueDate: t.dueDate || null,
    latestSubmissionId: t.latestSubmission ? t.latestSubmission._id.toString() : null,
    submissionId: t.latestSubmission ? t.latestSubmission._id.toString() : null,
  }));

  const feedbackToGive = feedbackToGiveDocs.map((t) => ({
    id: t._id.toString(),
    title: t.title || '',
    status: t.status,
    acceptedAt: t.acceptedAt || null,
  }));

  const organisation = organisationDoc
    ? {
        id: organisationDoc._id.toString(),
        name: organisationDoc.name,
        status: organisationDoc.status,
        ratingAvg: organisationDoc.ratingAvg || 0,
        ratingCount: organisationDoc.ratingCount || 0,
        rating: {
          average: organisationDoc.ratingAvg || 0,
          count: organisationDoc.ratingCount || 0,
        },
      }
    : null;

  return {
    taskCounts,
    publishedTasks,
    reviewQueue,
    feedbackToGive,
    organisation,
    organisationStatus: organisation ? organisation.status : null,
    organisationRating: organisation ? organisation.rating : null,
  };
};

export default {
  getStudentDashboard,
  getRequesterDashboard,
};
