import { jest } from '@jest/globals';
import { emit, on, EVENTS } from '../../src/utils/events.js';

describe('Event Bus Utilities', () => {
  test('EVENTS contains all required domain event keys', () => {
    const requiredEvents = [
      'user.registered',
      'profile.completed',
      'profile.viewed',
      'org.verified',
      'org.rejected',
      'project.published',
      'application.created',
      'application.selected',
      'application.rejected',
      'application.withdrawn',
      'project.assigned',
      'submission.created',
      'revision.requested',
      'submission.accepted',
      'feedback.submitted',
      'feedback.revealed',
      'coin.changed',
      'activity.logged',
      'assignment.ghosted',
      'premium.purchased',
    ];

    const definedEvents = Object.values(EVENTS);
    for (const evt of requiredEvents) {
      expect(definedEvents).toContain(evt);
    }
  });

  test('emit triggers subscribed on listener with payload', () => {
    const handler = jest.fn();
    const unsubscribe = on(EVENTS.COIN_CHANGED, handler);

    const payload = { userId: 'u123', amount: 20, reason: 'task_accepted' };
    emit(EVENTS.COIN_CHANGED, payload);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(payload);

    unsubscribe();
    emit(EVENTS.COIN_CHANGED, payload);
    expect(handler).toHaveBeenCalledTimes(1); // not called again
  });
});
