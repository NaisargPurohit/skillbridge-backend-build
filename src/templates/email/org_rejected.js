import { escapeHtml } from './escape.js';

export const org_rejected = (data = {}) => {
  const orgName = data.orgName || 'your organisation';
  const escapedOrgName = escapeHtml(orgName);
  const reason = data.reason || 'Verification criteria were not met.';
  const escapedReason = escapeHtml(reason);
  const link = data.link || '/orgs/me';
  const escapedLink = escapeHtml(link);

  const subject = `Organisation Verification Update: ${orgName}`;

  const text = `Hello,

Your organisation "${orgName}" could not be verified by the moderator team.

Reason: ${reason}

You can update your organisation details and re-submit for verification:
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
  <h2>Organisation Verification Update</h2>
  <p>Your organisation <strong>${escapedOrgName}</strong> could not be verified by the moderator team.</p>
  <p><strong>Reason provided:</strong> ${escapedReason}</p>
  <p>You can update your organisation details and re-submit for verification:</p>
  <p><a href="${escapedLink}" style="color: #2563eb; text-decoration: underline;">Update Organisation</a></p>
  <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;">
  <p style="color: #6b7280; font-size: 14px;">The SkillBridge Team</p>
</body>
</html>`;

  return { subject, text, html };
};

export default org_rejected;
