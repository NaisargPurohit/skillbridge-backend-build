/**
 * Guard registry for application creation.
 * Guards are executed sequentially before creating an application.
 * If any guard throws an AppError, the application is rejected.
 */

const guards = [];

/**
 * Registers an async guard function.
 *
 * @param {Function} fn - async fn({ project, student, application })
 */
export const register = (fn) => {
  if (typeof fn !== 'function') {
    throw new Error('Guard must be a function');
  }
  guards.push(fn);
};

/**
 * Runs all registered guards in sequence.
 *
 * @param {Object} context - { project, student, application }
 */
export const runGuards = async (context) => {
  for (const guard of guards) {
    await guard(context);
  }
};

/**
 * Clears all registered guards (used for testing and resets).
 */
export const clearGuards = () => {
  guards.length = 0;
};

/**
 * Returns a copy of the registered guards array.
 *
 * @returns {Array<Function>}
 */
export const getGuards = () => [...guards];

export default {
  register,
  runGuards,
  clearGuards,
  getGuards,
};
