import { escapeHtml } from './escape.js';

export const deadline_reminder = (data = {}) => {
  const taskTitle = data.taskTitle || 'your assigned task';
  const escapedTaskTitle = escapeHtml(taskTitle);
  const dueDate = data.dueDate ? new Date(data.dueDate).toISOString().slice(0, 10) : 'Within 48 hours';
  const escapedDueDate = escapeHtml(dueDate);
  const link = data.link || '/projects';
  const escapedLink = escapeHtml(link);

  const subject = `Upcoming Deadline: ${taskTitle}`;

  const text = `Hello,

This is a friendly reminder that your assigned task:
"${taskTitle}"
is due soon (${dueDate}).

Please submit your work or request an extension if needed:
${link}

Best regards,
The SkillBridge Team`;

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="font-family: sans-serif; line-height: 1.5; color: #333;">
  <h2>Upcoming Task Deadline</h2>
  <p>This is a friendly reminder that your assigned task is due soon:</p>
  <blockquote style="margin: 16px 0; padding: 10px 16px; border-left: 4px solid #f59e0b; background-color: #fef3c7;">
    <strong>${escapedTaskTitle}</strong>
  </blockquote>
  <p><strong>Due Date:</strong> ${escapedDueDate}</p>
  <p><a href="${escapedLink}" style="color: #2563eb; text-decoration: underline;">Submit your work</a></p>
  <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;">
  <p style="color: #6b7280; font-size: 14px;">The SkillBridge Team</p>
</body>
</html>`;

  return { subject, text, html };
};

export default deadline_reminder;
