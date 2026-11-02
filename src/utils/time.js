const systemClock = {
  now: () => new Date(),
};

let activeClock = systemClock;

export const setClock = (clock) => {
  if (!clock || typeof clock.now !== 'function') {
    throw new Error('Clock must provide a now() method returning a Date object');
  }
  activeClock = clock;
};

export const resetClock = () => {
  activeClock = systemClock;
};

export const now = () => activeClock.now();

export const istDateString = (date = now()) => {
  const d = typeof date === 'string' || typeof date === 'number' ? new Date(date) : date;
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(d);
};

export const istWeekKey = (date = now()) => {
  const d = typeof date === 'string' || typeof date === 'number' ? new Date(date) : date;
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  });
  const parts = formatter.formatToParts(d);
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      map[p.type] = parseInt(p.value, 10);
    }
  }

  const target = new Date(Date.UTC(map.year, map.month - 1, map.day));
  const dayNr = (target.getUTCDay() + 6) % 7; // Monday = 0, Sunday = 6
  target.setUTCDate(target.getUTCDate() - dayNr + 3); // Thursday of this week
  const firstThursday = target.getTime();

  target.setUTCMonth(0, 1);
  if (target.getUTCDay() !== 4) {
    target.setUTCMonth(0, 1 + ((4 - target.getUTCDay() + 7) % 7));
  }

  const weekNo = 1 + Math.ceil((firstThursday - target.getTime()) / 604800000);
  const isoYear = new Date(firstThursday).getUTCFullYear();

  return `${isoYear}-W${String(weekNo).padStart(2, '0')}`;
};

export const istDayBoundaries = (date = now()) => {
  const dateStr = istDateString(date);
  const [year, month, day] = dateStr.split('-').map(Number);
  const startTimestamp = Date.UTC(year, month - 1, day, 0, 0, 0, 0) - (5.5 * 3600 * 1000);
  const start = new Date(startTimestamp);
  const end = new Date(startTimestamp + (24 * 3600 * 1000) - 1);
  return { start, end };
};

export default {
  setClock,
  resetClock,
  now,
  istDateString,
  istWeekKey,
  istDayBoundaries,
};
