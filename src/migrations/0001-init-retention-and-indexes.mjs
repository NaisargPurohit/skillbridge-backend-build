export const id = '0001-init-retention-and-indexes';

export const up = async (db) => {
  // Safe idempotent migration: ensure chat sessions have 90-day TTL index
  const chatSessions = db.collection('chatsessions');
  await chatSessions.createIndex({ updatedAt: 1 }, { expireAfterSeconds: 90 * 86400, background: true });

  // Ensure llmusages have 180-day TTL index
  const llmUsages = db.collection('llmusages');
  await llmUsages.createIndex({ createdAt: 1 }, { expireAfterSeconds: 180 * 86400, background: true });
};

export const down = async (db) => {
  try {
    const chatSessions = db.collection('chatsessions');
    await chatSessions.dropIndex('updatedAt_1');
  } catch {
    // Non-fatal if index did not exist
  }

  try {
    const llmUsages = db.collection('llmusages');
    await llmUsages.dropIndex('createdAt_1');
  } catch {
    // Non-fatal if index did not exist
  }
};
