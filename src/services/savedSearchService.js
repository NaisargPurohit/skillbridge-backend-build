import mongoose from 'mongoose';
import { SavedSearch } from '../models/SavedSearch.js';
import { AppError } from '../utils/errors.js';

export const MAX_SAVED_SEARCHES_PER_USER = 5;

/**
 * Creates a new saved search for a student. Maximum 5 per user.
 *
 * @param {string|import('mongoose').Types.ObjectId} userId
 * @param {Object} data
 * @param {string} data.name
 * @param {Object} [data.filters={}]
 * @param {boolean} [data.alertsEnabled=true]
 * @returns {Promise<Object>} Created SavedSearch document
 */
export const createSavedSearch = async (userId, data) => {
  const count = await SavedSearch.countDocuments({ userId });
  if (count >= MAX_SAVED_SEARCHES_PER_USER) {
    throw new AppError(
      409,
      'SAVED_SEARCH_LIMIT',
      `Maximum ${MAX_SAVED_SEARCHES_PER_USER} saved searches allowed per user`
    );
  }

  const savedSearch = await SavedSearch.create({
    userId,
    name: data.name,
    filters: data.filters || {},
    alertsEnabled: data.alertsEnabled !== undefined ? data.alertsEnabled : true,
  });

  return savedSearch;
};

/**
 * Lists all saved searches owned by the specified user.
 *
 * @param {string|import('mongoose').Types.ObjectId} userId
 * @returns {Promise<Array>}
 */
export const listSavedSearches = async (userId) => {
  return SavedSearch.find({ userId }).sort({ createdAt: -1 });
};

/**
 * Updates a saved search. Enforces ownership check (own saved searches only).
 *
 * @param {string} id - SavedSearch ID
 * @param {string|import('mongoose').Types.ObjectId} userId - Authenticated student ID
 * @param {Object} data - Update data
 * @returns {Promise<Object>} Updated SavedSearch document
 */
export const updateSavedSearch = async (id, userId, data) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'SAVED_SEARCH_NOT_FOUND', 'Saved search not found');
  }

  const savedSearch = await SavedSearch.findById(id);
  if (!savedSearch) {
    throw new AppError(404, 'SAVED_SEARCH_NOT_FOUND', 'Saved search not found');
  }

  if (savedSearch.userId.toString() !== userId.toString()) {
    throw new AppError(403, 'FORBIDDEN', 'You can only modify your own saved searches');
  }

  if (data.name !== undefined) savedSearch.name = data.name;
  if (data.filters !== undefined) savedSearch.filters = data.filters;
  if (data.alertsEnabled !== undefined) savedSearch.alertsEnabled = data.alertsEnabled;

  await savedSearch.save();
  return savedSearch;
};

/**
 * Deletes a saved search. Enforces ownership check.
 *
 * @param {string} id - SavedSearch ID
 * @param {string|import('mongoose').Types.ObjectId} userId - Authenticated student ID
 * @returns {Promise<{ id: string, deleted: boolean }>}
 */
export const deleteSavedSearch = async (id, userId) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'SAVED_SEARCH_NOT_FOUND', 'Saved search not found');
  }

  const savedSearch = await SavedSearch.findById(id);
  if (!savedSearch) {
    throw new AppError(404, 'SAVED_SEARCH_NOT_FOUND', 'Saved search not found');
  }

  if (savedSearch.userId.toString() !== userId.toString()) {
    throw new AppError(403, 'FORBIDDEN', 'You can only delete your own saved searches');
  }

  await savedSearch.deleteOne();
  return { id, deleted: true };
};

export default {
  MAX_SAVED_SEARCHES_PER_USER,
  createSavedSearch,
  listSavedSearches,
  updateSavedSearch,
  deleteSavedSearch,
};
