import { Project } from '../models/Project.js';
import { User } from '../models/User.js';
import { notify } from '../services/notificationService.js';
import { emailService } from '../services/emailService.js';
import { messages } from '../config/messages.js';
import logger from '../utils/logger.js';

/**
 * Daily 09:00 job: notifies assigned students when an Assigned or Revision task
 * is due within 48 hours. Dispatches once per task.
 *
 * @param {Date} currentTime
 * @returns {Promise<{ remindedCount: number }>}
 */
export const runDeadlineReminders = async (currentTime) => {
  const now = currentTime instanceof Date ? currentTime : new Date(currentTime);
  const cutoff = new Date(now.getTime() + 48 * 60 * 60 * 1000);

  const projects = await Project.find({
    status: { $in: ['Assigned', 'Revision'] },
    removed: false,
    deadlineReminderSent: { $ne: true },
    assignedTo: { $ne: null },
    'scopeCard.dueDate': { $gte: now, $lte: cutoff },
  });

  let remindedCount = 0;

  for (const project of projects) {
    const updated = await Project.findOneAndUpdate(
      {
        _id: project._id,
        deadlineReminderSent: { $ne: true },
      },
      {
        $set: { deadlineReminderSent: true },
      },
      { new: true }
    );

    if (updated && updated.assignedTo) {
      const msg = messages.deadlineReminder(updated.scopeCard?.title);
      await notify(updated.assignedTo, {
        type: 'project.deadline_reminder',
        title: msg.title,
        message: msg.message,
        link: `/projects/${updated._id}`,
      });

      // Dispatch deadline reminder email
      try {
        const student = await User.findById(updated.assignedTo).select('email name emailNotifications');
        if (student?.email) {
          await emailService.send({
            to: student.email,
            template: 'deadline_reminder',
            data: {
              taskTitle: updated.scopeCard?.title,
              dueDate: updated.scopeCard?.dueDate,
              link: `/projects/${updated._id}`,
            },
            user: student,
            isEssential: false,
          });
        }
      } catch (err) {
        logger.error({ err: err.message, projectId: updated._id }, 'Failed to dispatch deadline reminder email');
      }

      remindedCount++;
      logger.info(
        { projectId: updated._id, studentId: updated.assignedTo },
        'Deadline reminder notification dispatched'
      );
    }
  }

  return { remindedCount };
};

export default runDeadlineReminders;

