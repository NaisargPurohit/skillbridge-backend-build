import { istDateString, istWeekKey, setClock, resetClock, now } from '../../src/utils/time.js';

describe('Time Utilities (Asia/Kolkata timezone & Injectable Clock)', () => {
  afterEach(() => {
    resetClock();
  });

  test('istDateString formats UTC date correctly in Asia/Kolkata (+05:30)', () => {
    // 2026-10-23 20:00:00 UTC is 2026-10-24 01:30:00 in IST
    const lateUtcDate = new Date('2026-10-23T20:00:00.000Z');
    expect(istDateString(lateUtcDate)).toBe('2026-10-24');

    // 2026-10-23 10:00:00 UTC is 2026-10-23 15:30:00 in IST
    const middayUtcDate = new Date('2026-10-23T10:00:00.000Z');
    expect(istDateString(middayUtcDate)).toBe('2026-10-23');
  });

  test('istWeekKey calculates ISO week key in Asia/Kolkata', () => {
    // 2026-10-23 is Friday of week 43
    const date = new Date('2026-10-23T12:00:00.000Z');
    expect(istWeekKey(date)).toBe('2026-W43');

    // 2026-01-01 is Thursday of week 1
    const newYear = new Date('2026-01-01T06:00:00.000Z');
    expect(istWeekKey(newYear)).toBe('2026-W01');
  });

  test('injectable clock controls now(), istDateString(), and istWeekKey()', () => {
    const fixedTime = new Date('2025-05-15T00:00:00.000Z');
    setClock({
      now: () => fixedTime,
    });

    expect(now().toISOString()).toBe('2025-05-15T00:00:00.000Z');
    expect(istDateString()).toBe('2025-05-15');
    expect(istWeekKey()).toBe('2025-W20');

    resetClock();
    expect(now().getTime()).toBeGreaterThanOrEqual(fixedTime.getTime());
  });
});
