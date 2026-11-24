import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { runBackup } from './backup.mjs';
import { runRestore } from './restore.mjs';
import { runChecks } from './integrityCheck.mjs';

export const runRestoreDrill = async () => {
  console.log(`[Drill] Initiating automated restore drill...`);

  const mongodSource = await MongoMemoryServer.create();
  const sourceUri = mongodSource.getUri();
  await mongoose.connect(sourceUri);

  // Populate sample document
  const testCol = mongoose.connection.collection('users');
  await testCol.insertOne({ name: 'Drill User', email: 'drill@example.com' });

  // 1. Perform backup
  const backupRes = await runBackup();

  // 2. Setup destination scratch database
  const mongodDest = await MongoMemoryServer.create();
  const destUri = mongodDest.getUri();

  // 3. Perform restore to destination
  await runRestore({
    archivePath: backupRes.path,
    targetUri: destUri,
    force: true,
    yes: true,
  });

  // 4. Verify integrity on restored scratch database
  await mongoose.disconnect();
  await mongoose.connect(destUri);
  const integrityReport = await runChecks();

  const status = integrityReport.clean ? 'CLEAN' : 'VIOLATIONS_FOUND';
  console.log(`[Drill] Integrity check report on restored database: ${status}`);
  console.log(`[Drill] Errors: ${integrityReport.errorCount}, Warnings: ${integrityReport.warningCount}`);

  await mongoose.disconnect();
  await mongodSource.stop();
  await mongodDest.stop();

  return {
    success: true,
    status,
    errorCount: integrityReport.errorCount,
    warningCount: integrityReport.warningCount,
  };
};

if (process.argv[1] && process.argv[1].endsWith('restoreDrill.mjs')) {
  await runRestoreDrill();
}
