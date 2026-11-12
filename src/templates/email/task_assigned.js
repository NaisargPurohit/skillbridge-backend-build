import { escapeHtml } from './escape.js';

export const task_assigned = (data = {}) => {
  const taskTitle = data.taskTitle || 'a new task';
  const escapedTaskTitle = escapeHtml(taskTitle);
  const dueDate = data.dueDate ? new Date(data.dueDate).toISOString().slice(0, 10) : 'TBD';
  const escapedDueDate = escapeHtml(dueDate);
  const link = data.link || '/projects';
  const escapedLink = escapeHtml(link);

  const subject = `You've Been Assigned: ${taskTitle}`;

  const text = `Hello,

Great news! Your application was accepted and you have been assigned to:
"${taskTitle}"

Due Date: ${dueDate}

View task scope and deliverables: ${link}

Best regards,
The SkillBridge Team`;

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="font-family: sans-serif; line-height: 1.5; color: #333;">
  <h2>You've Been Assigned to a Task!</h2>
  <p>Great news! Your application was accepted and you have been assigned to:</p>
  <blockquote style="margin: 16px 0; padding: 10px 16px; border-left: 4px solid #2563eb; background-color: #f3f4f6;">
    <strong>${escapedTaskTitle}</strong>
  </blockquote>
  <p><strong>Due Date:</strong> ${escapedDueDate}</p>
  <p><a href="${escapedLink}" style="color: #2563eb; text-decoration: underline;">View task scope and get started</a></p>
  <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;">
  <p style="color: #6b7280; font-size: 14px;">The SkillBridge Team</p>
</body>
</html>`;

  return { subject, text, html };
};

export default task_assigned;
