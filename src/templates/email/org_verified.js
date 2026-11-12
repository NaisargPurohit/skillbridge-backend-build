import { escapeHtml } from './escape.js';

export const org_verified = (data = {}) => {
  const orgName = data.orgName || 'your organisation';
  const escapedOrgName = escapeHtml(orgName);
  const link = data.link || '/orgs/me';
  const escapedLink = escapeHtml(link);

  const subject = `Organisation Verified: ${orgName}`;

  const text = `Congratulations!

Your organisation "${orgName}" has been verified by the moderator team.
You can now create and publish tasks to students on SkillBridge.

View your organisation: ${link}

Best regards,
The SkillBridge Team`;

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="font-family: sans-serif; line-height: 1.5; color: #333;">
  <h2>Congratulations!</h2>
  <p>Your organisation <strong>${escapedOrgName}</strong> has been verified by the moderator team.</p>
  <p>You can now create and publish tasks to students on SkillBridge.</p>
  <p><a href="${escapedLink}" style="color: #2563eb; text-decoration: underline;">View your organisation</a></p>
  <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;">
  <p style="color: #6b7280; font-size: 14px;">The SkillBridge Team</p>
</body>
</html>`;

  return { subject, text, html };
};

export default org_verified;
