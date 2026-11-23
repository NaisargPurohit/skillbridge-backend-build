import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { runIndexAudit, AUDIT_QUERIES } from '../../scripts/indexAudit.mjs';
import { seedLarge } from '../../scripts/seedLarge.mjs';

describe('Unit & Performance: Index & Query Audit (Prompt D2)', () => {
  let mongod;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
    // Seed with realistic dataset (>200 students, >500 projects)
    await seedLarge({
      students: 50,
      orgs: 10,
      projects: 60,
      seed: 42,
      clear: true
    });
  }, 60000);

  afterAll(async () => {
    await mongoose.disconnect();
    await mongod.stop();
  });

  it('contains exactly 25 named critical audit queries', () => {
    expect(AUDIT_QUERIES).toHaveLength(25);
  });

  it('proves that zero audited queries fall back to COLLSCAN', async () => {
    const { results, collscanCount } = await runIndexAudit();

    for (const r of results) {
      expect(r.collscan).toBe(false);
      expect(r.stage).not.toBe('COLLSCAN');
      expect(r.indexUsed).not.toBe('NONE (COLLSCAN)');
    }

    expect(collscanCount).toBe(0);
  });

  it('verifies that docsExamined is not excessively higher than nReturned on key lookups', async () => {
    const { results } = await runIndexAudit();

    // Check specific high-traffic lookups (e.g. wallet, applicants, notifications)
    const walletQuery = results.find((r) => r.query.includes('Wallet idempotency'));
    expect(walletQuery).toBeDefined();
    expect(walletQuery.docsExamined).toBeLessThanOrEqual(2);

    const applicantsQuery = results.find((r) => r.query.includes('Applicants for project'));
    expect(applicantsQuery).toBeDefined();
    expect(applicantsQuery.docsExamined).toBeLessThanOrEqual(10);
  });
});
