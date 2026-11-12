import { escapeHtml } from './escape.js';

export const password_reset = (data = {}) => {
  const resetUrl = data.resetUrl || data.link || '';
  const escapedResetUrl = escapeHtml(resetUrl);

  const subject = 'Reset Your SkillBridge Password';

  const text = `Hello,

We received a request to reset your SkillBridge account password.

Please click the link below to set a new password. This link is valid for 30 minutes:
${resetUrl}

If you did not request a password reset, you can safely ignore this email.

Best regards,
The SkillBridge Team`;

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="font-family: sans-serif; line-height: 1.5; color: #333;">
  <h2>Password Reset Request</h2>
  <p>We received a request to reset your SkillBridge account password.</p>
  <p>Please click the button below to choose a new password (valid for 30 minutes):</p>
  <p style="margin: 24px 0;">
    <a href="${escapedResetUrl}" style="background-color: #2563eb; color: #ffffff; padding: 10px 20px; text-decoration: none; border-radius: 4px; display: inline-block;">Reset Password</a>
  </p>
  <p>Or paste this link into your browser: <br><a href="${escapedResetUrl}" style="color: #2563eb;">${escapedResetUrl}</a></p>
  <p style="color: #6b7280; font-size: 14px;">If you did not request a password reset, you can safely ignore this email.</p>
  <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;">
  <p style="color: #6b7280; font-size: 14px;">The SkillBridge Team</p>
</body>
</html>`;

  return { subject, text, html };
};

export default password_reset;
