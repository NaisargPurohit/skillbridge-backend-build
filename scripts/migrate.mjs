import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { Migration } from '../src/models/Migration.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const MIGRATIONS_DIR = path.resolve(ROOT, 'src/migrations');

export const runMigrations = async (direction = 'up') => {
  const isDown = direction === 'down';
  console.log(`[Migrations] Running migrations (${isDown ? 'DOWN' : 'UP'})...`);

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.mjs') && !f.endsWith('.test.js'))
    .sort();

  const appliedDocs = await Migration.find().sort({ batch: 1, appliedAt: 1 }).lean();
  const appliedNames = new Set(appliedDocs.map((m) => m.name));

  if (!isDown) {
    // Up: apply unapplied migrations in ascending order
    const toApply = files.filter((f) => !appliedNames.has(f));
    if (toApply.length === 0) {
      console.log(`[Migrations] Nothing to migrate. Database schema is up to date.`);
      return [];
    }

    const maxBatch = appliedDocs.reduce((acc, curr) => Math.max(acc, curr.batch || 1), 0);
    const newBatch = maxBatch + 1;
    const executed = [];

    for (const file of toApply) {
      console.log(`[Migrations] Applying: ${file}`);
      const filePath = path.join(MIGRATIONS_DIR, file);
      const mod = await import(`file://${filePath}`);
      if (typeof mod.up === 'function') {
        await mod.up(mongoose.connection.db);
      }
      await Migration.create({
        name: file,
        batch: newBatch,
        appliedAt: new Date(),
      });
      executed.push(file);
    }
    console.log(`[Migrations] Successfully applied ${executed.length} migration(s).`);
    return executed;
  } else {
    // Down: roll back newest batch
    if (appliedDocs.length === 0) {
      console.log(`[Migrations] No migrations to roll back.`);
      return [];
    }
    const maxBatch = appliedDocs.reduce((acc, curr) => Math.max(acc, curr.batch || 1), 0);
    const toRollback = appliedDocs.filter((m) => m.batch === maxBatch).reverse();
    const rolledBack = [];

    for (const record of toRollback) {
      console.log(`[Migrations] Rolling back: ${record.name}`);
      const filePath = path.join(MIGRATIONS_DIR, record.name);
      if (fs.existsSync(filePath)) {
        const mod = await import(`file://${filePath}`);
        if (typeof mod.down === 'function') {
          await mod.down(mongoose.connection.db);
        }
      }
      await Migration.deleteOne({ _id: record._id });
      rolledBack.push(record.name);
    }
    console.log(`[Migrations] Rolled back batch ${maxBatch} (${rolledBack.length} migration(s)).`);
    return rolledBack;
  }
};

if (process.argv[1] && process.argv[1].endsWith('migrate.mjs')) {
  const direction = process.argv.includes('--down') ? 'down' : 'up';
  if (mongoose.connection.readyState === 0) {
    const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/skillbridge';
    await mongoose.connect(uri);
  }
  await runMigrations(direction);
  await mongoose.disconnect();
}
