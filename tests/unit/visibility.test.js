import { buildVisibilityFilter } from '../../src/services/visibility.js';

describe('Unit: Visibility Filter (services/visibility.js)', () => {
  test('returns standard Published and non-removed filter', () => {
    const filter = buildVisibilityFilter();
    expect(filter).toEqual({
      status: 'Published',
      removed: false,
    });
  });

  test('accepts user and now parameters without altering base filter (placeholder for Prompt 30)', () => {
    const mockUser = { _id: '123', role: 'student' };
    const mockNow = new Date('2026-11-02T12:00:00Z');

    const filter = buildVisibilityFilter(mockUser, mockNow);
    expect(filter).toEqual({
      status: 'Published',
      removed: false,
    });
  });
});

