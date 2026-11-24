import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import mongoose from 'mongoose';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const BACKUPS_DIR = path.resolve(ROOT, 'backups');

export const runRestore = async ({
  archivePath = null,
  targetUri = null,
  force = false,
  yes = false,
  drop = true,
} = {}) => {
  const env = process.env.NODE_ENV;
  const destinationUri = targetUri || process.env.RESTORE_TARGET_URI || 'mongodb://localhost:27017/skillbridge_restore';
  const sanitizedUri = destinationUri.replace(/\/\/([^:]+):([^@]+)@/, '//***:***@');
  console.log(`[Restore] Restoring data into: ${sanitizedUri}`);

  const isProdEnv = env === 'production';
  const isProdDbName = /(?:^|\/)(?:prod|production)(?:[?\/]|$)/i.test(destinationUri);
  if ((isProdEnv || isProdDbName) && !force) {
    throw new Error('Refusing to restore into production database without explicit --force confirmation flag.');
  }

  const liveUri = process.env.MONGODB_URI;
  if (liveUri && (destinationUri === liveUri || destinationUri === liveUri.replace(/\?.*/, '')) && !yes) {
    throw new Error('Refusing to overwrite live database without explicit --yes confirmation flag.');
  }

  let fileToRestore = archivePath;
  if (!fileToRestore) {
    // Pick newest backup in backups directory
    if (!fs.existsSync(BACKUPS_DIR)) {
      throw new Error(`No backups directory found at ${BACKUPS_DIR}`);
    }
    const files = fs
      .readdirSync(BACKUPS_DIR)
      .filter((f) => f.endsWith('.gz') || f.endsWith('.json'))
      .map((f) => ({ file: f, path: path.join(BACKUPS_DIR, f), time: fs.statSync(path.join(BACKUPS_DIR, f)).mtimeMs }))
      .sort((a, b) => b.time - a.time);

    if (files.length === 0) {
      throw new Error('No backup archive found to restore.');
    }
    fileToRestore = files[0].path;
  }

  console.log(`[Restore] Using archive: ${fileToRestore}`);

  if (fileToRestore.endsWith('.gz')) {
    let mongorestoreAvailable = false;
    try {
      execSync('mongorestore --version', { stdio: 'ignore' });
      mongorestoreAvailable = true;
    } catch {
      mongorestoreAvailable = false;
    }

    if (mongorestoreAvailable) {
      const dropFlag = drop ? '--drop' : '';
      execSync(`mongorestore --uri="${destinationUri}" --archive="${fileToRestore}" --gzip ${dropFlag}`, {
        stdio: 'inherit',
      });
    } else {
      throw new Error('mongorestore binary not available to restore .gz archive.');
    }
  } else if (fileToRestore.endsWith('.json')) {
    const raw = fs.readFileSync(fileToRestore, 'utf-8');
    const dumpData = JSON.parse(raw);

    const conn = await mongoose.createConnection(destinationUri).asPromise();
    for (const [colName, docs] of Object.entries(dumpData)) {
      if (drop) {
        try {
          await conn.dropCollection(colName);
        } catch {
          // Non-fatal if collection did not exist
        }
      }
      if (Array.isArray(docs) && docs.length > 0) {
        await conn.collection(colName).insertMany(docs);
      }
    }
    await conn.close();
  }

  console.log(`[Restore] Restore completed successfully.`);
  return { success: true, restoredFrom: fileToRestore, destinationUri: sanitizedUri };
};

if (process.argv[1] && process.argv[1].endsWith('restore.mjs')) {
  const force = process.argv.includes('--force');
  const yes = process.argv.includes('--yes');
  await runRestore({ force, yes });
}
