import { paginate, pageResult } from '../../src/utils/paginate.js';

describe('Pagination Utilities', () => {
  test('paginate applies default page (1) and limit (20)', () => {
    const result = paginate({});
    expect(result).toEqual({
      page: 1,
      limit: 20,
      skip: 0,
    });
  });

  test('paginate parses valid numbers and calculates correct skip offset', () => {
    const result = paginate({ page: '3', limit: '15' });
    expect(result).toEqual({
      page: 3,
      limit: 15,
      skip: 30,
    });
  });

  test('paginate caps limit to maximum of 50', () => {
    const result = paginate({ page: '1', limit: '100' });
    expect(result).toEqual({
      page: 1,
      limit: 50,
      skip: 0,
    });
  });

  test('paginate handles negative or invalid values gracefully', () => {
    const result = paginate({ page: '-5', limit: 'abc' });
    expect(result).toEqual({
      page: 1,
      limit: 20,
      skip: 0,
    });
  });

  test('pageResult returns standardized pagination metadata structure', () => {
    const items = [
      { id: '1', name: 'Task A' },
      { id: '2', name: 'Task B' },
    ];
    const total = 50;
    const page = 2;
    const limit = 20;

    const result = pageResult(items, total, page, limit);
    expect(result).toEqual({
      items,
      page: 2,
      limit: 20,
      total: 50,
    });
  });
});
