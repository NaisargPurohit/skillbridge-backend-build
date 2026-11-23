# SkillBridge Data Operations & Reliability Guide (OPS_DATA.md)

**Scope:** Backup, Restore, Disaster Recovery, and Database Migrations (Prompt D4)  
**Target Engine:** MongoDB with Mongoose  

---

## 1. Backup Strategy

### Schedule & Mechanism
- **Engine Utility:** \`mongodump\` with \`--gzip\` compression and archive format.
- **Fallback:** Automated native JSON collection exporter for environments lacking binary utilities.
  > **Note:** The native JSON collection export/restore fallback is designed strictly for local development and CI testing environments. Production deployments MUST install and use official MongoDB database tools (\`mongodump\` / \`mongorestore\`).
- **Storage Directory:** \`backups/\` (enforced in \`.gitignore\`).
- **Retention Policy:** Exactly 7 newest backups are kept; older archives are pruned automatically on every backup run.
- **Security:** Database connection URIs with embedded credentials are sanitized in logs (\`mongodb://***:***@...\`).

### Command
\`\`\`bash
npm run db:backup
\`\`\`

---

## 2. Restore Procedure

### Production Safety Guard
To prevent accidental data loss in live environments:
1. Restores default to an isolated target URI or scratch database (\`skillbridge_restore\`).
2. When \`NODE_ENV=production\`, restores refuse to proceed without an explicit \`--force\` flag.

### Command
\`\`\`bash
npm run db:restore
# Or restore into specific alternate database
RESTORE_TARGET_URI="mongodb://localhost:27017/scratch_db" npm run db:restore
\`\`\`

---

## 3. Disaster Recovery & Restore Drill

### Automated Drill Protocol
SkillBridge executes an end-to-end restore drill script (\`scripts/restoreDrill.mjs\` or \`npm run db:drill\`):
1. Captures a live archive snapshot.
2. Creates an ephemeral scratch database.
3. Restores the archive completely into the scratch database.
4. Executes the full suite of data integrity checks (\`scripts/integrityCheck.mjs\`) against the scratch database.
5. Verifies 0 structural or orphan violations before tearing down scratch resources.

### Verified Drill Execution Output
- **Execution Date:** 2026-11-23
- **Command:** \`npm run db:drill\` (invoking \`scripts/restoreDrill.mjs\`)
- **Status:** PASS
- **Execution Telemetry:**
  - Exported Collections: 5
  - Target: Ephemeral MongoMemoryServer scratch instance
  - Restore Mechanism: Native JSON collection ingestion
  - Integrity Status: \`CLEAN\`
  - Integrity Errors: 0
  - Integrity Warnings: 0

---

## 4. Database Migrations

### Architecture
- Schema transformations and index modifications are stored in \`src/migrations/NNNN-*.mjs\`.
- Execution state is tracked in the \`Migration\` collection (\`name\`, \`batch\`, \`appliedAt\`).
- Every migration must be **idempotent** and export both \`up(db)\` and \`down(db)\` handlers.

### Migration Commands
\`\`\`bash
npm run migrate         # Applies all pending migrations in ascending order
npm run migrate:down    # Rolls back the latest batch of applied migrations
\`\`\`
