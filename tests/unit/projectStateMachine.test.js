import {
  transition,
  PROJECT_TRANSITIONS,
  transitionTable,
  PROJECT_STATUSES,
} from '../../src/services/projectStateMachine.js';

describe('Unit: Project State Machine (services/projectStateMachine.js)', () => {
  test('exports PROJECT_TRANSITIONS and transitionTable matching exact workflow', () => {
    expect(transitionTable).toBe(PROJECT_TRANSITIONS);
    expect(PROJECT_TRANSITIONS).toEqual({
      Draft: ['Published'],
      Published: ['Assigned'],
      Assigned: ['Submitted'],
      Submitted: ['Revision', 'Accepted'],
      Revision: ['Submitted'],
      Accepted: ['Closed'],
      Closed: [],
    });
  });

  describe('Legal Transitions', () => {
    test.each([
      ['Draft', 'Published'],
      ['Published', 'Assigned'],
      ['Assigned', 'Submitted'],
      ['Submitted', 'Revision'],
      ['Submitted', 'Accepted'],
      ['Revision', 'Submitted'],
      ['Accepted', 'Closed'],
    ])('allows legal transition from %s to %s', (fromStatus, toStatus) => {
      const project = { status: fromStatus };
      const updated = transition(project, toStatus);
      expect(updated.status).toBe(toStatus);
    });
  });

  describe('Illegal Transitions', () => {
    // Generate all illegal pairs among the 7 statuses
    const illegalTransitions = [];
    for (const fromStatus of PROJECT_STATUSES) {
      const allowed = PROJECT_TRANSITIONS[fromStatus] || [];
      for (const toStatus of PROJECT_STATUSES) {
        if (!allowed.includes(toStatus)) {
          illegalTransitions.push([fromStatus, toStatus]);
        }
      }
    }

    test.each(illegalTransitions)(
      'rejects illegal transition from %s to %s with 409 ILLEGAL_TRANSITION',
      (fromStatus, toStatus) => {
        const project = { status: fromStatus };
        expect(() => transition(project, toStatus)).toThrow(
          expect.objectContaining({
            status: 409,
            code: 'ILLEGAL_TRANSITION',
          })
        );
      }
    );
  });

  describe('Invalid Inputs', () => {
    test('throws 400 when invalid project object is passed', () => {
      expect(() => transition(null, 'Published')).toThrow(
        expect.objectContaining({
          status: 400,
          code: 'INVALID_PROJECT',
        })
      );
      expect(() => transition({}, 'Published')).toThrow(
        expect.objectContaining({
          status: 400,
          code: 'INVALID_PROJECT',
        })
      );
    });
  });
});
