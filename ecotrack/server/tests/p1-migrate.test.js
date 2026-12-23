import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import SmartBin from '../models/SmartBin.js';
import User from '../models/User.js';
import { migrateP1 } from '../scripts/migrate-p1.js';

describe('P1-T11 migrate-p1', () => {
  before(async () => {
    await connectDb();
  });

  beforeEach(async () => {
    await clearDb();
  });

  after(async () => {
    await closeDb();
  });

  it('dry-run changes nothing; real run backfills SmartBin.geo and User.tokenVersion idempotently', async () => {
    await SmartBin.collection.insertOne({
      binId: 'BIN-OLD',
      location: { lat: 18.4386, lng: 79.1288 },
      fillPercentage: 20,
    });
    await User.collection.insertOne({
      name: 'Legacy User',
      email: 'legacy@ecotrack.local',
      password: 'hashedpassword',
      role: 'citizen',
      isActive: true,
    });

    const dry = await migrateP1({ dryRun: true });
    assert.equal(dry.dryRun, true);
    assert.equal(dry.binsBackfilled, 1);
    assert.equal(dry.usersUpdated, 1);

    const binBefore = await SmartBin.collection.findOne({ binId: 'BIN-OLD' });
    assert.equal(binBefore.geo, undefined);
    const userBefore = await User.collection.findOne({ email: 'legacy@ecotrack.local' });
    assert.equal(userBefore.tokenVersion, undefined);

    const run1 = await migrateP1({ dryRun: false });
    assert.equal(run1.binsBackfilled, 1);
    assert.equal(run1.usersUpdated, 1);

    const binAfter = await SmartBin.collection.findOne({ binId: 'BIN-OLD' });
    assert.deepEqual(binAfter.geo, { type: 'Point', coordinates: [79.1288, 18.4386] });
    const userAfter = await User.collection.findOne({ email: 'legacy@ecotrack.local' });
    assert.equal(userAfter.tokenVersion, 0);

    const run2 = await migrateP1({ dryRun: false });
    assert.equal(run2.changed, 0);
  });
});
