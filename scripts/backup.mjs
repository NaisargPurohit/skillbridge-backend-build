import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import mongoose from 'mongoose';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const BACKUPS_DIR = path.resolve(ROOT, 'backups');

export const pruneBackups = (dir = BACKUPS_DIR, keepCount = 7) => {
  if (!fs.existsSync(dir)) return [];

  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.gz') || f.endsWith('.json'))
    .map((f) => {
      const fullPath = path.join(dir, f);
      const stat = fs.statSync(fullPath);
      return { file: f, path: fullPath, mtime: stat.mtimeMs };
    })
    .sort((a, b) => b.mtime - a.mtime);

  const pruned = [];
  if (files.length > keepCount) {
    const toRemove = files.slice(keepCount);
    for (const item of toRemove) {
      fs.unlinkSync(item.path);
      pruned.push(item.file);
    }
  }
  return pruned;
};

export const runBackup = async ({ outDir = BACKUPS_DIR } = {}) => {
  fs.mkdirSync(outDir, { recursive: true });

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/skillbridge';
  // Never log raw connection URI containing credentials
  const sanitizedUri = uri.replace(/\/\/([^:]+):([^@]+)@/, '//***:***@');
  console.log(`[Backup] Initiating backup for target database... (Target: ${sanitizedUri})`);

  let mongodumpAvailable = false;
  try {
    execSync('mongodump --version', { stdio: 'ignore' });
    mongodumpAvailable = true;
  } catch {
    mongodumpAvailable = false;
  }

  let finalPath = '';
  let format = '';

  if (mongodumpAvailable) {
    const filename = `backup-${timestamp}.gz`;
    finalPath = path.join(outDir, filename);
    format = 'gz';
    console.log(`[Backup] Using mongodump binary with gzip compression...`);
    execSync(`mongodump --uri="${uri}" --archive="${finalPath}" --gzip`, {
      stdio: 'inherit',
    });
  } else {
    console.log(`[Backup] mongodump binary not found. Falling back to native JSON collection export...`);
    const filename = `backup-${timestamp}.json`;
    finalPath = path.join(outDir, filename);
    format = 'json';
    const collections = await mongoose.connection.db.collections();
    const dumpData = {};

    for (const col of collections) {
      const name = col.collectionName;
      if (name.startsWith('system.')) continue;
      const docs = await col.find({}).toArray();
      dumpData[name] = docs;
    }

    fs.writeFileSync(finalPath, JSON.stringify(dumpData), 'utf-8');
    console.log(`[Backup] Exported ${Object.keys(dumpData).length} collections to ${finalPath}`);
  }

  const pruned = pruneBackups(outDir, 7);
  if (pruned.length > 0) {
    console.log(`[Backup] Pruned ${pruned.length} older backups, keeping 7 newest.`);
  }

  console.log(`[Backup] Backup complete: ${finalPath}`);
  return { success: true, timestamp, path: finalPath, format };
};

if (process.argv[1] && process.argv[1].endsWith('backup.mjs')) {
  if (mongoose.connection.readyState === 0) {
    const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/skillbridge';
    await mongoose.connect(uri);
  }
  await runBackup();
  await mongoose.disconnect();
}
