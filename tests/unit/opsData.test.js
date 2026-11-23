import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { pruneBackups, runBackup } from '../../scripts/backup.mjs';
import { runRestore } from '../../scripts/restore.mjs';
import { runMigrations } from '../../scripts/migrate.mjs';
import { Migration } from '../../src/models/Migration.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');
const TEST_DIR = path.resolve(ROOT, 'scratch/backups-test');

let mongod;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  if (fs.existsSync(TEST_DIR)) {
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
  }
});

describe('Unit: Backup, Restore and Migrations (Prompt D4)', () => {
  test('pruneBackups keeps exactly 7 newest archives and removes older ones', () => {
    fs.mkdirSync(TEST_DIR, { recursive: true });

    // Create 10 fake backup files with staggered modification times
    for (let i = 1; i <= 10; i++) {
      const filePath = path.join(TEST_DIR, `backup-2026-11-23-0${i}.gz`);
      fs.writeFileSync(filePath, `test-content-${i}`);
      const time = Date.now() - (10 - i) * 1000;
      fs.utimesSync(filePath, time / 1000, time / 1000);
    }

    const pruned = pruneBackups(TEST_DIR, 7);
    expect(pruned.length).toBe(3);

    const remaining = fs.readdirSync(TEST_DIR).filter((f) => f.endsWith('.gz'));
    expect(remaining.length).toBe(7);
  });

  test('runMigrations runs up idempotently and supports down rollback', async () => {
    await Migration.deleteMany({});

    // 1. First migration run
    const applied = await runMigrations('up');
    expect(applied.length).toBeGreaterThanOrEqual(1);

    // 2. Second migration run should do nothing (idempotent)
    const secondRun = await runMigrations('up');
    expect(secondRun.length).toBe(0);

    // 3. Rollback
    const rolledBack = await runMigrations('down');
    expect(rolledBack.length).toBe(applied.length);

    const records = await Migration.find({});
    expect(records.length).toBe(0);
  });

  test('backup and restore in JSON fallback mode restores documents accurately and checks refusal', async () => {
    // Populate test collection
    const testCol = mongoose.connection.collection('scratch_items');
    await testCol.deleteMany({});
    await testCol.insertMany([
      { title: 'Item 1', val: 100 },
      { title: 'Item 2', val: 200 },
      { title: 'Item 3', val: 300 },
    ]);

    const backupRes = await runBackup({ outDir: TEST_DIR });
    expect(backupRes.success).toBe(true);
    expect(backupRes.path.endsWith('.json') || backupRes.path.endsWith('.gz')).toBe(true);
    expect(fs.existsSync(backupRes.path)).toBe(true);

    const scratchDb = await MongoMemoryServer.create();
    const scratchUri = scratchDb.getUri();

    // Verify refusal to overwrite live URI without --yes
    const prevUri = process.env.MONGODB_URI;
    process.env.MONGODB_URI = scratchUri;
    await expect(
      runRestore({ archivePath: backupRes.path, targetUri: scratchUri, force: true, yes: false })
    ).rejects.toThrow('Refusing to overwrite live database without explicit --yes confirmation flag.');
    process.env.MONGODB_URI = prevUri;

    // Successful restore with yes=true
    const restoreRes = await runRestore({
      archivePath: backupRes.path,
      targetUri: scratchUri,
      force: true,
      yes: true,
    });
    expect(restoreRes.success).toBe(true);

    const scratchConn = await mongoose.createConnection(scratchUri).asPromise();
    const restoredCount = await scratchConn.collection('scratch_items').countDocuments();
    expect(restoredCount).toBe(3);
    await scratchConn.close();
    await scratchDb.stop();
  });
});
