import { messages } from '../../src/config/messages.js';

describe('Unit: Notification Messages Configuration (config/messages.js)', () => {
  test('exports all required notification message generators', () => {
    expect(typeof messages.applicationCreated).toBe('function');
    expect(typeof messages.projectAssigned).toBe('function');
    expect(typeof messages.applicationRejected).toBe('function');
    expect(typeof messages.orgVerified).toBe('function');
    expect(typeof messages.orgRejected).toBe('function');
    expect(typeof messages.submissionCreated).toBe('function');
    expect(typeof messages.revisionRequested).toBe('function');
    expect(typeof messages.submissionAccepted).toBe('function');
    expect(typeof messages.feedbackRevealed).toBe('function');
    expect(typeof messages.assignmentGhosted).toBe('function');
  });

  test('generators return title and message without sensitive data', () => {
    const samples = [
      messages.applicationCreated('Autonomous Robot UI'),
      messages.projectAssigned('Autonomous Robot UI'),
      messages.applicationRejected('Autonomous Robot UI'),
      messages.orgVerified('Robotics Club'),
      messages.orgRejected('Robotics Club', 'Incomplete registration documents'),
      messages.submissionCreated('Autonomous Robot UI'),
      messages.revisionRequested('Autonomous Robot UI'),
      messages.submissionAccepted('Autonomous Robot UI'),
      messages.feedbackRevealed('Autonomous Robot UI'),
      messages.assignmentGhosted('Autonomous Robot UI'),
    ];

    const sensitivePatterns = [
      /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/, // email
      /password/i,
      /token/i,
      /jwt/i,
      /secret/i,
    ];

    for (const sample of samples) {
      expect(sample).toHaveProperty('title');
      expect(sample).toHaveProperty('message');
      expect(typeof sample.title).toBe('string');
      expect(typeof sample.message).toBe('string');
      expect(sample.title.length).toBeGreaterThan(0);
      expect(sample.message.length).toBeGreaterThan(0);

      const combinedText = `${sample.title} ${sample.message}`;
      for (const pattern of sensitivePatterns) {
        expect(combinedText).not.toMatch(pattern);
      }
    }
  });

  test('generators gracefully handle empty arguments with sensible defaults', () => {
    const defaults = [
      messages.applicationCreated(),
      messages.projectAssigned(),
      messages.applicationRejected(),
      messages.orgVerified(),
      messages.orgRejected(),
      messages.submissionCreated(),
      messages.revisionRequested(),
      messages.submissionAccepted(),
      messages.feedbackRevealed(),
      messages.assignmentGhosted(),
    ];

    for (const def of defaults) {
      expect(def.title).toBeTruthy();
      expect(def.message).toBeTruthy();
    }
  });
});
