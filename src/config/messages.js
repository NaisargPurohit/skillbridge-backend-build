/**
 * Centralized notification message templates for SkillBridge.
 *
 * Rules:
 * - All in-app notification titles and messages reside here.
 * - Never include sensitive credentials (passwords, tokens, secret keys, or emails).
 */

export const messages = Object.freeze({
  applicationCreated: (projectTitle) => ({
    title: 'New Application Received',
    message: projectTitle
      ? `A student has applied to your task "${projectTitle}".`
      : 'A student has submitted an application for your task.',
  }),

  projectAssigned: (projectTitle) => ({
    title: 'Application Selected',
    message: projectTitle
      ? `Congratulations! You have been selected for "${projectTitle}".`
      : 'Congratulations! You have been selected for the task.',
  }),

  applicationRejected: (projectTitle) => ({
    title: 'Application Update',
    message: projectTitle
      ? `Your application for "${projectTitle}" was not selected.`
      : 'Your application for the task was not selected.',
  }),

  orgVerified: (orgName) => ({
    title: 'Organisation Verified',
    message: orgName
      ? `Your organisation "${orgName}" has been verified by the moderation team.`
      : 'Your organisation has been verified by the moderation team.',
  }),

  orgRejected: (orgName, reason) => ({
    title: 'Organisation Verification Declined',
    message: reason
      ? `Verification for "${orgName || 'your organisation'}" was declined: ${reason}`
      : `Verification for "${orgName || 'your organisation'}" was declined.`,
  }),

  // Placeholders for subsequent prompts
  submissionCreated: (projectTitle) => ({
    title: 'Work Submitted',
    message: projectTitle
      ? `Work has been submitted for review on "${projectTitle}".`
      : 'Work has been submitted for review.',
  }),

  revisionRequested: (projectTitle) => ({
    title: 'Revision Requested',
    message: projectTitle
      ? `A revision has been requested for "${projectTitle}".`
      : 'A revision has been requested for your submission.',
  }),

  submissionAccepted: (projectTitle) => ({
    title: 'Submission Accepted',
    message: projectTitle
      ? `Your submission for "${projectTitle}" was accepted! SkillCoins rewarded.`
      : 'Your submission was accepted! SkillCoins rewarded.',
  }),

  feedbackRevealed: (projectTitle) => ({
    title: 'Feedback Available',
    message: projectTitle
      ? `Ratings and feedback for "${projectTitle}" are now visible.`
      : 'Ratings and feedback for your completed project are now visible.',
  }),

  assignmentGhosted: (projectTitle) => ({
    title: 'Task Inactive',
    message: projectTitle
      ? `Assignment activity deadline passed for "${projectTitle}".`
      : 'Assignment activity deadline passed without activity.',
  }),

  moderatorWarning: (note) => ({
    title: 'Moderator Warning',
    message: note
      ? `You have received a moderation warning: ${note}`
      : 'You have received a moderation warning from the moderation team.',
  }),

  reportOutcome: (action, note) => ({
    title: 'Report Update',
    message: `Your report has been reviewed. Outcome: ${action}.${note ? ` Note: ${note}` : ''}`,
  }),

  deadlineReminder: (projectTitle) => ({
    title: 'Deadline Approaching',
    message: projectTitle
      ? `Task "${projectTitle}" is due within 48 hours. Please submit your work on time.`
      : 'Your assigned task is due within 48 hours. Please submit your work on time.',
  }),

  stakeReleased: (projectTitle, amount = 30) => ({
    title: 'Coin Stake Released',
    message: projectTitle
      ? `Your ${amount} SkillCoins stake for "${projectTitle}" has been returned to your balance.`
      : `Your ${amount} SkillCoins stake has been returned to your balance.`,
  }),

  stakeForfeited: (projectTitle, amount = 30) => ({
    title: 'Coin Stake Forfeited',
    message: projectTitle
      ? `Your ${amount} SkillCoins stake for "${projectTitle}" has been forfeited due to inactivity.`
      : `Your ${amount} SkillCoins stake has been forfeited due to inactivity.`,
  }),

  teamInvite: (projectTitle, leadName) => ({
    title: 'Team Task Invitation',
    message: leadName
      ? `${leadName} invited you to join a team for "${projectTitle || 'a task'}".`
      : `You have been invited to join a team for "${projectTitle || 'a task'}".`,
  }),

  teamConfirmation: (projectTitle, memberName) => ({
    title: 'Team Member Confirmed',
    message: memberName
      ? `${memberName} confirmed joining your team for "${projectTitle || 'a task'}".`
      : `A team member confirmed joining your team for "${projectTitle || 'a task'}".`,
  }),

  teamInviteExpired: (projectTitle) => ({
    title: 'Team Invitation Expired',
    message: projectTitle
      ? `The team invitation for "${projectTitle}" has expired.`
      : 'A team invitation has expired.',
  }),
});

export default messages;
