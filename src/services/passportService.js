import mongoose from 'mongoose';
import PDFDocument from 'pdfkit';
import { User } from '../models/User.js';
import { StudentProfile } from '../models/StudentProfile.js';
import { Project } from '../models/Project.js';
import { Organisation } from '../models/Organisation.js';
import { Feedback } from '../models/Feedback.js';
import { getStreak } from './activityService.js';
import { AppError } from '../utils/errors.js';
import { now } from '../utils/time.js';

/**
 * Builds the Impact Passport data object for a student from verified work only.
 *
 * @param {string|mongoose.Types.ObjectId} userId
 * @param {Date|string|number} [clockNow=null]
 * @returns {Promise<Object>}
 */
export const build = async (userId, clockNow = null) => {
  if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
    throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student not found');
  }

  const user = await User.findById(userId).lean();
  if (!user || user.role !== 'student') {
    throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student not found');
  }

  const profile = await StudentProfile.findOne({ userId }).lean();
  if (!profile) {
    throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student profile not found');
  }

  const currentTime = clockNow instanceof Date ? clockNow : (clockNow ? new Date(clockNow) : now());

  // Collect Accepted or Closed projects assigned to this student or where student was on the team (verified work only)
  const projects = await Project.find({
    $or: [{ assignedTo: user._id }, { team: user._id }],
    status: { $in: ['Accepted', 'Closed'] },
    removed: { $ne: true },
  })
    .sort({ acceptedAt: -1, createdAt: -1 })
    .lean();

  // Single-query batch organisation lookup
  const orgIds = [...new Set(projects.map((p) => p.orgId?.toString()).filter(Boolean))];
  const organisations = orgIds.length > 0
    ? await Organisation.find({ _id: { $in: orgIds } }).select('name').lean()
    : [];
  const orgMap = new Map(organisations.map((o) => [o._id.toString(), o.name || '']));

  // Collect revealed feedback for this student on these projects
  const projectIds = projects.map((p) => p._id);
  const feedbacks = projectIds.length > 0
    ? await Feedback.find({
        projectId: { $in: projectIds },
        toUserId: user._id,
        revealedAt: { $ne: null },
      })
        .select('projectId overall revealedAt')
        .lean()
    : [];
  const feedbackMap = new Map(feedbacks.map((f) => [f.projectId.toString(), f]));

  // Build verified completed tasks
  const completedTasks = projects.map((p) => {
    const orgName = orgMap.get(p.orgId?.toString()) || '';
    const fb = feedbackMap.get(p._id.toString());

    const task = {
      title: p.scopeCard?.title || '',
      organisation: orgName,
      organisationName: orgName,
      sdgTags: p.scopeCard?.sdgTags || [],
      isGreen: Boolean(p.scopeCard?.isGreen),
      effortHours: p.scopeCard?.effortHours ?? 0,
      acceptedAt: p.acceptedAt || p.updatedAt || p.createdAt,
    };

    // Only include ratingReceived if feedback has been revealed
    if (fb && typeof fb.overall === 'number') {
      task.ratingReceived = fb.overall;
    }

    return task;
  });

  // Compute totals
  const totals = {
    tasks: projects.length,
    hours: projects.reduce((acc, p) => acc + (p.scopeCard?.effortHours || 0), 0),
    greenTasks: projects.filter((p) => Boolean(p.scopeCard?.isGreen)).length,
  };

  // Compute average rating from revealed feedback
  const revealedRatings = completedTasks
    .filter((t) => typeof t.ratingReceived === 'number')
    .map((t) => t.ratingReceived);

  let averageRating = null;
  if (revealedRatings.length > 0) {
    const sum = revealedRatings.reduce((a, b) => a + b, 0);
    averageRating = Number((sum / revealedRatings.length).toFixed(1));
  } else if (profile.ratingCount > 0 && typeof profile.ratingAvg === 'number') {
    averageRating = profile.ratingAvg;
  }

  // Get activity streak for badge calculations
  let streakMetrics = { current: 0, longest: 0 };
  try {
    streakMetrics = await getStreak(user._id, currentTime);
  } catch {
    // Graceful fallback if activity log is empty
  }

  // Compute badges: first_task, five_tasks, green_task, streak_7, streak_30, five_star
  const badges = [];
  if (totals.tasks >= 1) {
    badges.push('first_task');
  }
  if (totals.tasks >= 5) {
    badges.push('five_tasks');
  }
  if (totals.greenTasks >= 1) {
    badges.push('green_task');
  }
  if (streakMetrics.longest >= 7 || streakMetrics.current >= 7) {
    badges.push('streak_7');
  }
  if (streakMetrics.longest >= 30 || streakMetrics.current >= 30) {
    badges.push('streak_30');
  }
  if (
    revealedRatings.some((r) => r >= 5) ||
    (averageRating !== null && averageRating >= 5 && totals.tasks > 0)
  ) {
    badges.push('five_star');
  }

  return {
    userId: user._id.toString(),
    name: user.name,
    studentName: user.name,
    bio: profile.bio || '',
    skills: (profile.skills || []).map((s) => ({
      name: s.name,
      level: s.level,
    })),
    tasks: completedTasks,
    completedTasks,
    totals,
    averageRating,
    ratingAvg: averageRating ?? 0,
    badges,
    hoursBasis: 'estimated_from_scope_card',
    generatedAt: currentTime.toISOString(),
  };
};

/**
 * Retrieves the student's passport enforcing access rules:
 * Returns 404 unless profile has passportVisible true or caller is owner or moderator.
 * Hidden profiles never produce a public passport.
 *
 * @param {string|mongoose.Types.ObjectId} targetUserId
 * @param {Object|null} [viewer=null]
 * @param {Date|string|number} [clockNow=null]
 * @returns {Promise<Object>}
 */
export const getPassport = async (targetUserId, viewer = null, clockNow = null) => {
  if (!targetUserId || !mongoose.Types.ObjectId.isValid(targetUserId)) {
    throw new AppError(404, 'PASSPORT_NOT_FOUND', 'Impact passport not found');
  }

  const user = await User.findById(targetUserId).lean();
  if (!user || user.role !== 'student') {
    throw new AppError(404, 'PASSPORT_NOT_FOUND', 'Impact passport not found');
  }

  const profile = await StudentProfile.findOne({ userId: targetUserId }).lean();
  if (!profile) {
    throw new AppError(404, 'PASSPORT_NOT_FOUND', 'Impact passport not found');
  }

  const isOwner = Boolean(viewer && viewer._id.toString() === user._id.toString());
  const isModerator = Boolean(viewer && viewer.role === 'moderator');
  const isPublicAllowed = !user.hidden && Boolean(profile.passportVisible);

  if (!isOwner && !isModerator && !isPublicAllowed) {
    throw new AppError(404, 'PASSPORT_NOT_FOUND', 'Impact passport not found or not visible');
  }

  return build(targetUserId, clockNow);
};

/**
 * Generates a clean, single-page PDF Impact Passport using pdfkit.
 * Includes a footer stating that hours are estimates from the task cards
 * and that the platform does not guarantee skill levels.
 *
 * @param {Object} passport
 * @returns {Promise<Buffer>}
 */
export const generatePassportPdf = async (passport) => {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 40,
      bufferPages: true,
      autoFirstPage: true,
    });

    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width;
    const pageHeight = doc.page.height;
    const margin = 40;
    const contentWidth = pageWidth - margin * 2;

    // Header styling
    doc.rect(margin, margin, contentWidth, 50).fill('#0f172a');
    doc.fillColor('#ffffff').fontSize(18).font('Helvetica-Bold');
    doc.text('SKILLBRIDGE IMPACT PASSPORT', margin + 15, margin + 12);
    doc.fontSize(9).font('Helvetica').fillColor('#94a3b8');
    doc.text('Verified Student Micro-Work Portfolio & Verified Impact', margin + 15, margin + 34);

    let currentY = margin + 65;

    // Student identity
    doc.fillColor('#0f172a').fontSize(16).font('Helvetica-Bold');
    doc.text(passport.name || passport.studentName || 'Student', margin, currentY);
    currentY += 20;

    if (passport.bio) {
      doc.fillColor('#475569').fontSize(9).font('Helvetica');
      const bioText = passport.bio.length > 200 ? `${passport.bio.slice(0, 197)}...` : passport.bio;
      doc.text(bioText, margin, currentY, { width: contentWidth, lineGap: 2 });
      currentY = doc.y + 12;
    }

    // Totals grid (4 summary cards)
    const cardWidth = (contentWidth - 30) / 4;
    const cardHeight = 44;
    const cardY = currentY;

    const cards = [
      { label: 'Verified Tasks', val: String(passport.totals?.tasks ?? 0) },
      { label: 'Effort Hours', val: `${passport.totals?.hours ?? 0} hrs*` },
      { label: 'Green Tasks', val: String(passport.totals?.greenTasks ?? 0) },
      {
        label: 'Average Rating',
        val: passport.averageRating !== null && passport.averageRating !== undefined
          ? `${passport.averageRating} / 5.0`
          : 'No ratings yet',
      },
    ];

    cards.forEach((c, idx) => {
      const cardX = margin + idx * (cardWidth + 10);
      doc.rect(cardX, cardY, cardWidth, cardHeight).fillAndStroke('#f8fafc', '#e2e8f0');
      doc.fillColor('#64748b').fontSize(8).font('Helvetica');
      doc.text(c.label, cardX + 8, cardY + 8);
      doc.fillColor('#0f172a').fontSize(12).font('Helvetica-Bold');
      doc.text(c.val, cardX + 8, cardY + 22);
    });

    currentY = cardY + cardHeight + 16;

    // Badges Section
    doc.fillColor('#0f172a').fontSize(11).font('Helvetica-Bold');
    doc.text('Earned Badges', margin, currentY);
    currentY += 14;

    const badgeLabels = {
      first_task: 'First Task Complete',
      five_tasks: '5 Tasks Milestone',
      green_task: 'Green Impact Champion',
      streak_7: '7-Day Streak',
      streak_30: '30-Day Streak',
      five_star: '5-Star Excellence',
    };

    const earnedBadges = (passport.badges || []).map((b) => badgeLabels[b] || b);
    doc.fillColor('#334155').fontSize(9).font('Helvetica');
    if (earnedBadges.length > 0) {
      doc.text(earnedBadges.join('  •  '), margin, currentY, { width: contentWidth });
    } else {
      doc.text('No badges earned yet.', margin, currentY);
    }
    currentY = doc.y + 12;

    // Skills Section
    doc.fillColor('#0f172a').fontSize(11).font('Helvetica-Bold');
    doc.text('Skills & Self-Reported Proficiency', margin, currentY);
    currentY += 14;

    const skills = passport.skills || [];
    doc.fillColor('#334155').fontSize(9).font('Helvetica');
    if (skills.length > 0) {
      const skillString = skills.map((s) => `${s.name} (Lvl ${s.level})`).join('  •  ');
      doc.text(skillString, margin, currentY, { width: contentWidth });
    } else {
      doc.text('No skills listed.', margin, currentY);
    }
    currentY = doc.y + 14;

    // Completed Projects Table
    doc.fillColor('#0f172a').fontSize(11).font('Helvetica-Bold');
    doc.text('Verified Completed Work', margin, currentY);
    currentY += 14;

    const tasks = passport.tasks || [];
    if (tasks.length === 0) {
      doc.fillColor('#64748b').fontSize(9).font('Helvetica');
      doc.text('No completed tasks yet.', margin, currentY);
      currentY = doc.y + 10;
    } else {
      // Table header
      doc.rect(margin, currentY, contentWidth, 20).fill('#f1f5f9');
      doc.fillColor('#475569').fontSize(8).font('Helvetica-Bold');
      doc.text('TASK TITLE', margin + 6, currentY + 6, { width: 180 });
      doc.text('ORGANISATION', margin + 190, currentY + 6, { width: 130 });
      doc.text('HOURS', margin + 325, currentY + 6, { width: 45 });
      doc.text('ACCEPTED', margin + 375, currentY + 6, { width: 65 });
      doc.text('RATING', margin + 445, currentY + 6, { width: 60 });

      currentY += 22;

      // Render up to 7 tasks to guarantee single-page constraint
      const maxDisplayTasks = 7;
      const displayTasks = tasks.slice(0, maxDisplayTasks);

      displayTasks.forEach((t, i) => {
        const rowBg = i % 2 === 0 ? '#ffffff' : '#f8fafc';
        doc.rect(margin, currentY, contentWidth, 22).fill(rowBg);

        doc.fillColor('#0f172a').fontSize(8).font('Helvetica-Bold');
        const titleText = t.title.length > 32 ? `${t.title.slice(0, 30)}...` : t.title;
        doc.text(titleText, margin + 6, currentY + 6, { width: 180 });

        doc.fillColor('#475569').font('Helvetica');
        const orgText = (t.organisationName || t.organisation || 'Organisation').slice(0, 24);
        doc.text(orgText, margin + 190, currentY + 6, { width: 130 });

        doc.text(`${t.effortHours ?? 0}h`, margin + 325, currentY + 6, { width: 45 });

        const dateStr = t.acceptedAt ? new Date(t.acceptedAt).toISOString().slice(0, 10) : '-';
        doc.text(dateStr, margin + 375, currentY + 6, { width: 65 });

        const ratingStr = typeof t.ratingReceived === 'number' ? `${t.ratingReceived} ★` : '-';
        doc.text(ratingStr, margin + 445, currentY + 6, { width: 60 });

        currentY += 22;
      });

      if (tasks.length > maxDisplayTasks) {
        doc.fillColor('#64748b').fontSize(8).font('Helvetica-Oblique');
        doc.text(`+ ${tasks.length - maxDisplayTasks} additional completed tasks verified on platform`, margin + 6, currentY + 4);
      }
    }

    // Required Footer:
    // "a footer stating that hours are estimates from the task cards and that the platform does not guarantee skill levels."
    const footerY = pageHeight - margin - 35;
    doc.strokeColor('#cbd5e1').lineWidth(0.5).moveTo(margin, footerY).lineTo(margin + contentWidth, footerY).stroke();

    doc.fillColor('#64748b').fontSize(7.5).font('Helvetica');
    doc.text(
      '* Note: Effort hours are estimates from the task cards and that the platform does not guarantee skill levels.',
      margin,
      footerY + 8,
      { width: contentWidth, align: 'center' }
    );
    doc.text(
      `Generated on ${passport.generatedAt ? passport.generatedAt.slice(0, 10) : new Date().toISOString().slice(0, 10)} • Verified SkillBridge Impact Document`,
      margin,
      footerY + 20,
      { width: contentWidth, align: 'center' }
    );

    doc.end();
  });
};

export default {
  build,
  getPassport,
  generatePassportPdf,
};

