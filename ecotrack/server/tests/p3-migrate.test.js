import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { connectDb, closeDb } from './helpers/db.js';
import CaptureToken from '../models/CaptureToken.js';
import WasteReport from '../models/WasteReport.js';
import { migrateP3 } from '../scripts/migrate-p3.js';

describe('P3-T7 migrate-p3', () => {
  before(async () => {
    await connectDb();
  });

  after(async () => {
    await closeDb();
  });

  it('ensures CaptureToken and WasteReport P3 indexes idempotently and supports --dry-run', async () => {
    const dry = await migrateP3({ dryRun: true });
    assert.equal(dry.dryRun, true);
    assert.equal(dry.indexesEnsured, 0);

    const run1 = await migrateP3({ dryRun: false });
    assert.equal(run1.indexesEnsured, 2);

    const ctIdx = await CaptureToken.collection.indexes();
    assert.ok(ctIdx.some((i) => JSON.stringify(i.key) === JSON.stringify({ tokenHash: 1 })));
    assert.ok(ctIdx.some((i) => JSON.stringify(i.key) === JSON.stringify({ expiresAt: 1 })));

    const wrIdx = await WasteReport.collection.indexes();
    assert.ok(wrIdx.some((i) => JSON.stringify(i.key) === JSON.stringify({ citizen: 1, clientRequestId: 1 })));

    const run2 = await migrateP3({ dryRun: false });
    assert.equal(run2.indexesEnsured, 2);
  });
});
