import { org_verified } from './org_verified.js';
import { org_rejected } from './org_rejected.js';
import { password_reset } from './password_reset.js';
import { task_assigned } from './task_assigned.js';
import { deadline_reminder } from './deadline_reminder.js';
import { escapeHtml } from './escape.js';

export const templates = {
  org_verified,
  org_rejected,
  password_reset,
  task_assigned,
  deadline_reminder,
};

export {
  org_verified,
  org_rejected,
  password_reset,
  task_assigned,
  deadline_reminder,
  escapeHtml,
};

export default templates;
