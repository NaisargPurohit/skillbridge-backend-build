import {
  escapeRegex,
  buildProjectFilter,
} from '../../src/services/projectSearchService.js';

describe('Unit: Project Search Service (services/projectSearchService.js)', () => {
  describe('escapeRegex', () => {
    test('escapes regex metacharacters properly', () => {
      expect(escapeRegex('.*')).toBe('\\.\\*');
      expect(escapeRegex('(')).toBe('\\(');
      expect(escapeRegex('[test]+?^$')).toBe('\\[test\\]\\+\\?\\^\\$');
      expect(escapeRegex('hello world')).toBe('hello world');
      expect(escapeRegex('')).toBe('');
    });
  });

  describe('buildProjectFilter', () => {
    test('defaults to visibility filter when no query is passed', () => {
      const filter = buildProjectFilter({});
      expect(filter).toMatchObject({
        status: 'Published',
        removed: false,
      });
      expect(filter.$or).toBeDefined();
    });

    test('adds $text search when q is provided', () => {
      const filter = buildProjectFilter({ q: 'react dashboard' });
      expect(filter.$text).toEqual({ $search: 'react dashboard' });
      expect(filter.status).toBe('Published');
      expect(filter.removed).toBe(false);
    });

    test('adds skills $in filter for comma-separated skills', () => {
      const filter = buildProjectFilter({ skill: 'react, typescript , NODE' });
      expect(filter['scopeCard.skills.name']).toEqual({
        $in: ['react', 'typescript', 'node'],
      });
    });

    test('adds effort bounds properly', () => {
      const minOnly = buildProjectFilter({ effortMin: 10 });
      expect(minOnly['scopeCard.effortHours']).toEqual({ $gte: 10 });

      const maxOnly = buildProjectFilter({ effortMax: 30 });
      expect(maxOnly['scopeCard.effortHours']).toEqual({ $lte: 30 });

      const both = buildProjectFilter({ effortMin: 5, effortMax: 20 });
      expect(both['scopeCard.effortHours']).toEqual({ $gte: 5, $lte: 20 });
    });

    test('adds dueBefore filter as Date object', () => {
      const dateStr = '2026-12-01T00:00:00.000Z';
      const filter = buildProjectFilter({ dueBefore: dateStr });
      expect(filter['scopeCard.dueDate']).toEqual({ $lte: new Date(dateStr) });
    });

    test('adds compensation filter', () => {
      const paidFilter = buildProjectFilter({ comp: 'paid' });
      expect(paidFilter['scopeCard.compensation']).toBe('paid');

      const volFilter = buildProjectFilter({ comp: 'volunteer' });
      expect(volFilter['scopeCard.compensation']).toBe('volunteer');
    });

    test('adds green filter', () => {
      const greenFilter = buildProjectFilter({ green: true });
      expect(greenFilter['scopeCard.isGreen']).toBe(true);

      const notGreenFilter = buildProjectFilter({ green: false });
      expect(notGreenFilter['scopeCard.isGreen']).toBe(false);
    });

    test('adds sdg tags $in filter for comma-separated integers', () => {
      const filter = buildProjectFilter({ sdg: '7, 11, 13, invalid, 25' });
      expect(filter['scopeCard.sdgTags']).toEqual({ $in: [7, 11, 13] });
    });

    test('combines multiple filters correctly', () => {
      const filter = buildProjectFilter({
        q: 'climate',
        skill: 'python',
        comp: 'paid',
        green: true,
        sdg: '13',
        effortMin: 10,
        effortMax: 25,
      });

      expect(filter.status).toBe('Published');
      expect(filter.removed).toBe(false);
      expect(filter.$text).toEqual({ $search: 'climate' });
      expect(filter['scopeCard.skills.name']).toEqual({ $in: ['python'] });
      expect(filter['scopeCard.compensation']).toBe('paid');
      expect(filter['scopeCard.isGreen']).toBe(true);
      expect(filter['scopeCard.sdgTags']).toEqual({ $in: [13] });
      expect(filter['scopeCard.effortHours']).toEqual({ $gte: 10, $lte: 25 });
    });
  });
});

