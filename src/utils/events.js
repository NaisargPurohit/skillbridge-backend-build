import { EventEmitter } from 'node:events';

export const EVENTS = Object.freeze({
  USER_REGISTERED: 'user.registered',
  PROFILE_COMPLETED: 'profile.completed',
  PROFILE_VIEWED: 'profile.viewed',
  ORG_VERIFIED: 'org.verified',
  ORG_REJECTED: 'org.rejected',
  PROJECT_PUBLISHED: 'project.published',
  APPLICATION_CREATED: 'application.created',
  APPLICATION_SELECTED: 'application.selected',
  APPLICATION_REJECTED: 'application.rejected',
  APPLICATION_WITHDRAWN: 'application.withdrawn',
  PROJECT_ASSIGNED: 'project.assigned',
  SUBMISSION_CREATED: 'submission.created',
  REVISION_REQUESTED: 'revision.requested',
  SUBMISSION_ACCEPTED: 'submission.accepted',
  FEEDBACK_SUBMITTED: 'feedback.submitted',
  FEEDBACK_REVEALED: 'feedback.revealed',
  COIN_CHANGED: 'coin.changed',
  ACTIVITY_LOGGED: 'activity.logged',
  ASSIGNMENT_GHOSTED: 'assignment.ghosted',
  PREMIUM_PURCHASED: 'premium.purchased',
});

class SkillBridgeEventBus extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(100);
  }
}

export const eventBus = new SkillBridgeEventBus();

export const emit = (event, payload) => {
  return eventBus.emit(event, payload);
};

export const on = (event, handler) => {
  eventBus.on(event, handler);
  return () => {
    eventBus.off(event, handler);
  };
};

export default {
  eventBus,
  emit,
  on,
  EVENTS,
};
