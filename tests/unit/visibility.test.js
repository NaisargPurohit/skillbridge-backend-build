import { buildVisibilityFilter } from '../../src/services/visibility.js';

describe('Unit: Visibility Filter (services/visibility.js)', () => {
  const mockNow = new Date('2026-11-02T12:00:00Z');

  test('returns standard Published filter when called with no arguments', () => {
    const filter = buildVisibilityFilter();
    expect(filter).toEqual({
      status: 'Published',
      removed: false,
    });
  });

  test('returns filter with allowed early access conditions for anonymous visitors', () => {
    const filter = buildVisibilityFilter(null, mockNow);
    expect(filter).toEqual({
      status: 'Published',
      removed: false,
      $or: [
        { visibleToAllAt: { $lte: mockNow } },
        { visibleToAllAt: null },
        { visibleToAllAt: { $exists: false } },
      ],
    });
  });

  test('returns every Published task for moderators', () => {
    const modUser = { _id: 'mod1', role: 'moderator' };
    const filter = buildVisibilityFilter(modUser, mockNow);
    expect(filter).toEqual({
      status: 'Published',
      removed: false,
    });
  });

  test('returns every Published task for premium users', () => {
    const premiumUser = {
      _id: 'prem1',
      role: 'student',
      premiumUntil: new Date('2026-11-10T12:00:00Z'),
    };
    const filter = buildVisibilityFilter(premiumUser, mockNow);
    expect(filter).toEqual({
      status: 'Published',
      removed: false,
    });
  });

  test('returns filter allowing visibleToAllAt <= now OR createdBy for regular users', () => {
    const regularUser = { _id: 'user1', role: 'student', premiumUntil: null };
    const filter = buildVisibilityFilter(regularUser, mockNow);
    expect(filter).toEqual({
      status: 'Published',
      removed: false,
      $or: [
        { visibleToAllAt: { $lte: mockNow } },
        { visibleToAllAt: null },
        { visibleToAllAt: { $exists: false } },
        { createdBy: 'user1' },
      ],
    });
  });
});

