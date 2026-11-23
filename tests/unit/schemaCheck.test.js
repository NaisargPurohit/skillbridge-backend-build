import mongoose from 'mongoose';
import { compareModelWithSchema } from '../../scripts/schemaCheck.mjs';

describe('Unit: Schema Checker (scripts/schemaCheck.mjs)', () => {
  it('correctly reports matching model and schema spec', () => {
    const fixtureSchema = new mongoose.Schema({
      name: { type: String, required: true },
      count: { type: Number, default: 0 },
      createdAt: { type: Date, default: Date.now }
    });
    fixtureSchema.index({ name: 1 }, { unique: true });
    fixtureSchema.index({ createdAt: 1 }, { expireAfterSeconds: 3600 });

    const FixtureModel = mongoose.model('FixtureMatch', fixtureSchema);

    const spec = {
      fields: {
        _id: { type: 'ObjectId' },
        name: { type: 'String', required: true },
        count: { type: 'Number' },
        createdAt: { type: 'Date' }
      },
      indexes: [
        { keys: { name: 1 }, options: { unique: true } },
        { keys: { createdAt: 1 }, options: { expireAfterSeconds: 3600 } }
      ]
    };

    const res = compareModelWithSchema('FixtureMatch', FixtureModel, spec);
    expect(res.notImplemented).toBe(false);
    expect(res.hasIssues).toBe(false);
    expect(res.issues.missingFields).toHaveLength(0);
    expect(res.issues.wrongTTL).toHaveLength(0);
  });

  it('detects missing fields in model', () => {
    const fixtureSchema = new mongoose.Schema({
      name: { type: String, required: true }
    });
    const FixtureMissing = mongoose.model('FixtureMissing', fixtureSchema);

    const spec = {
      fields: {
        _id: { type: 'ObjectId' },
        name: { type: 'String', required: true },
        expectedField: { type: 'Number' }
      },
      indexes: []
    };

    const res = compareModelWithSchema('FixtureMissing', FixtureModelMissingWrapper(FixtureMissing), spec);
    expect(res.hasIssues).toBe(true);
    expect(res.issues.missingFields).toContain('expectedField');
  });

  it('detects mismatched TTL values in indexes', () => {
    const fixtureSchema = new mongoose.Schema({
      createdAt: { type: Date, default: Date.now }
    });
    fixtureSchema.index({ createdAt: 1 }, { expireAfterSeconds: 1800 });
    const FixtureTTL = mongoose.model('FixtureTTL', fixtureSchema);

    const spec = {
      fields: {
        _id: { type: 'ObjectId' },
        createdAt: { type: 'Date' }
      },
      indexes: [
        { keys: { createdAt: 1 }, options: { expireAfterSeconds: 3600 } }
      ]
    };

    const res = compareModelWithSchema('FixtureTTL', FixtureTTL, spec);
    expect(res.hasIssues).toBe(true);
    expect(res.issues.wrongTTL).toHaveLength(1);
    expect(res.issues.wrongTTL[0]).toEqual({
      keys: 'createdAt:1',
      expected: 3600,
      actual: 1800
    });
  });

  it('handles non-existent / not implemented models gracefully', () => {
    const res = compareModelWithSchema('NonExistent', null, { fields: {} });
    expect(res.notImplemented).toBe(true);
  });
});

function FixtureModelMissingWrapper(m) {
  return m;
}
