import { jest } from '@jest/globals';
import { register, runGuards, clearGuards, getGuards } from '../../src/services/applyGuards.js';
import { AppError } from '../../src/utils/errors.js';

describe('Unit: Apply Guards Registry (services/applyGuards.js)', () => {
  beforeEach(() => {
    clearGuards();
  });

  afterAll(() => {
    clearGuards();
  });

  test('registers and retrieves guards', () => {
    const guard1 = jest.fn();
    const guard2 = jest.fn();

    register(guard1);
    register(guard2);

    const guards = getGuards();
    expect(guards).toHaveLength(2);
    expect(guards[0]).toBe(guard1);
    expect(guards[1]).toBe(guard2);
  });

  test('throws if registered guard is not a function', () => {
    expect(() => register(null)).toThrow('Guard must be a function');
    expect(() => register('not a fn')).toThrow('Guard must be a function');
  });

  test('runs guards in sequential registration order with context', async () => {
    const executionOrder = [];

    const guard1 = jest.fn(async (ctx) => {
      executionOrder.push(1);
      ctx.step1 = true;
    });

    const guard2 = jest.fn(async (ctx) => {
      executionOrder.push(2);
      ctx.step2 = true;
    });

    register(guard1);
    register(guard2);

    const context = { project: { id: 'p1' }, student: { id: 's1' }, application: {} };
    await runGuards(context);

    expect(executionOrder).toEqual([1, 2]);
    expect(guard1).toHaveBeenCalledWith(context);
    expect(guard2).toHaveBeenCalledWith(context);
    expect(context.step1).toBe(true);
    expect(context.step2).toBe(true);
  });

  test('halts execution immediately if a guard throws an AppError', async () => {
    const guard1 = jest.fn(async () => {});
    const guard2 = jest.fn(async () => {
      throw new AppError(400, 'GUARD_FAILED', 'Condition not met');
    });
    const guard3 = jest.fn(async () => {});

    register(guard1);
    register(guard2);
    register(guard3);

    await expect(runGuards({})).rejects.toThrow('Condition not met');
    expect(guard1).toHaveBeenCalledTimes(1);
    expect(guard2).toHaveBeenCalledTimes(1);
    expect(guard3).not.toHaveBeenCalled();
  });

  test('clearGuards clears the registry', () => {
    register(jest.fn());
    expect(getGuards()).toHaveLength(1);
    clearGuards();
    expect(getGuards()).toHaveLength(0);
  });
});
