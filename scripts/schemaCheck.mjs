import fs from 'fs';
import path from 'path';

/**
 * Normalizes index specifications for reliable comparison.
 */
function normalizeKeys(keys) {
  if (!keys) return {};
  const sorted = {};
  for (const k of Object.keys(keys).sort()) {
    sorted[k] = keys[k];
  }
  return sorted;
}

function indexKeyString(keys) {
  const norm = normalizeKeys(keys);
  return Object.entries(norm).map(([k, v]) => `${k}:${v}`).join(',');
}

/**
 * Compares an implemented Mongoose model against a schema.json entry.
 */
export function compareModelWithSchema(modelName, model, schemaSpec) {
  const issues = {
    missingFields: [],
    extraFields: [],
    typeMismatches: [],
    missingIndexes: [],
    wrongTTL: []
  };

  if (!model || !model.schema) {
    return { notImplemented: true, issues };
  }

  const modelPaths = model.schema.paths;
  const specFields = schemaSpec.fields || {};

  // Check fields in spec against model
  for (const [fieldName, fieldDef] of Object.entries(specFields)) {
    if (fieldName.startsWith('scopeCard.')) {
      // Sub-path of embedded scopeCard
      const subName = fieldName.replace('scopeCard.', '');
      const scopeCardSub = model.schema.path('scopeCard')?.schema?.paths;
      if (!scopeCardSub || !scopeCardSub[subName]) {
        issues.missingFields.push(fieldName);
      } else {
        const actualType = scopeCardSub[subName].instance;
        if (actualType !== fieldDef.type) {
          issues.typeMismatches.push({
            field: fieldName,
            expected: fieldDef.type,
            actual: actualType
          });
        }
      }
    } else {
      if (!modelPaths[fieldName]) {
        issues.missingFields.push(fieldName);
      } else {
        const actualType = modelPaths[fieldName].instance;
        if (actualType !== fieldDef.type) {
          issues.typeMismatches.push({
            field: fieldName,
            expected: fieldDef.type,
            actual: actualType
          });
        }
      }
    }
  }

  // Check extra fields in model not in spec (ignoring __v)
  for (const fieldName of Object.keys(modelPaths)) {
    if (fieldName === '__v') continue;
    if (!specFields[fieldName]) {
      issues.extraFields.push(fieldName);
    }
  }

  // Compare indexes
  const modelIndexes = (model.schema.indexes() || []).map(([keys, opts]) => ({
    keys: normalizeKeys(keys),
    keyStr: indexKeyString(keys),
    opts: opts || {}
  }));

  const specIndexes = (schemaSpec.indexes || []).map((idx) => ({
    keys: normalizeKeys(idx.keys),
    keyStr: indexKeyString(idx.keys),
    opts: idx.options || {}
  }));

  for (const specIdx of specIndexes) {
    const matched = modelIndexes.find((m) => m.keyStr === specIdx.keyStr);
    if (!matched) {
      issues.missingIndexes.push(specIdx.keyStr);
    } else {
      // Check TTL if specified
      if (specIdx.opts.expireAfterSeconds !== undefined) {
        if (matched.opts.expireAfterSeconds !== specIdx.opts.expireAfterSeconds) {
          issues.wrongTTL.push({
            keys: specIdx.keyStr,
            expected: specIdx.opts.expireAfterSeconds,
            actual: matched.opts.expireAfterSeconds
          });
        }
      }
    }
  }

  const hasIssues =
    issues.missingFields.length > 0 ||
    issues.extraFields.length > 0 ||
    issues.typeMismatches.length > 0 ||
    issues.missingIndexes.length > 0 ||
    issues.wrongTTL.length > 0;

  return { notImplemented: false, hasIssues, issues };
}

/**
 * Main runner function
 */
export async function runSchemaCheck(options = {}) {
  const schemaPath = options.schemaPath || path.resolve('docs/schema.json');
  const modelsDir = options.modelsDir || path.resolve('src/models');
  const log = options.log || console.log;

  if (!fs.existsSync(schemaPath)) {
    throw new Error(`Schema contract not found at ${schemaPath}`);
  }

  const schemaJson = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  const collectionNames = Object.keys(schemaJson);

  const report = [];
  let failureCount = 0;

  for (const modelName of collectionNames) {
    const spec = schemaJson[modelName];
    const modelFilePath = path.join(modelsDir, `${modelName}.js`);

    if (!fs.existsSync(modelFilePath)) {
      report.push({
        model: modelName,
        status: 'not implemented',
        details: 'Model file does not exist'
      });
      continue;
    }

    let modelModule;
    try {
      modelModule = await import(
        process.platform === 'win32'
          ? `file://${modelFilePath.replace(/\\/g, '/')}`
          : modelFilePath
      );
    } catch (err) {
      report.push({
        model: modelName,
        status: 'error loading',
        details: err.message
      });
      failureCount++;
      continue;
    }

    const model = modelModule.default || modelModule[modelName];
    const { notImplemented, hasIssues, issues } = compareModelWithSchema(
      modelName,
      model,
      spec
    );

    if (notImplemented) {
      report.push({
        model: modelName,
        status: 'not implemented',
        details: 'Model schema missing'
      });
    } else if (hasIssues) {
      failureCount++;
      report.push({
        model: modelName,
        status: 'MISMATCH',
        details: issues
      });
    } else {
      report.push({
        model: modelName,
        status: 'MATCH',
        details: 'All fields, types, and indexes match contract'
      });
    }
  }

  // Print results table
  log('================================================================================');
  log('                     SKILLBRIDGE SCHEMA CONTRACT CHECKER                        ');
  log('================================================================================');
  log(
    `Checked ${collectionNames.length} contract collections against implemented models:`
  );
  log('--------------------------------------------------------------------------------');

  for (const entry of report) {
    const statusFormatted =
      entry.status === 'MATCH'
        ? '[OK] MATCH'
        : entry.status === 'not implemented'
        ? '[--] NOT IMPLEMENTED'
        : '[FAIL] ' + entry.status;
    log(`${entry.model.padEnd(20)} | ${statusFormatted.padEnd(22)}`);
    if (entry.status === 'MISMATCH') {
      log('   Details:', JSON.stringify(entry.details, null, 2));
    }
  }

  log('--------------------------------------------------------------------------------');
  log(`Summary: ${collectionNames.length - failureCount} passed, ${failureCount} failed.`);

  return { success: failureCount === 0, report, failureCount };
}

// Direct script execution
import { pathToFileURL } from 'url';

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  runSchemaCheck()
    .then(({ success }) => {
      if (!success) {
        process.exit(1);
      }
    })
    .catch((err) => {
      console.error('Schema check fatal error:', err);
      process.exit(1);
    });
}
