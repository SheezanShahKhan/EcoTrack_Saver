import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { connectDb, closeDb } from './helpers/db.js';
import User from '../models/User.js';
import SmartBin from '../models/SmartBin.js';
import WasteReport from '../models/WasteReport.js';
import RefreshToken from '../models/RefreshToken.js';
import Notification from '../models/Notification.js';

describe('P1-T5 models and indexes', () => {
  before(async () => {
    await connectDb();
  });

  after(async () => {
    await closeDb();
  });

  it('SmartBin has geo path and auto-populates geo from location', async () => {
    assert.ok(SmartBin.schema.path('geo.type'));
    assert.ok(SmartBin.schema.path('geo.coordinates'));
    const bin = new SmartBin({ binId: 'BIN-GEO', location: { lat: 18.4386, lng: 79.1288 } });
    await bin.validate();
    assert.deepEqual(bin.geo.toObject(), { type: 'Point', coordinates: [79.1288, 18.4386] });
  });

  it('creates all P1 indexes listed in ARCHITECTURE §2.11', async () => {
    await Promise.all([
      User.createIndexes(),
      SmartBin.createIndexes(),
      WasteReport.createIndexes(),
      RefreshToken.createIndexes(),
      Notification.createIndexes(),
    ]);

    const hasIndex = (indexes, keys) => indexes.some((idx) => JSON.stringify(idx.key) === JSON.stringify(keys));

    const wrIdx = await WasteReport.collection.indexes();
    assert.ok(hasIndex(wrIdx, { geo: '2dsphere' }));
    assert.ok(hasIndex(wrIdx, { citizen: 1, createdAt: -1, _id: -1 }));
    assert.ok(hasIndex(wrIdx, { status: 1, createdAt: -1, _id: -1 }));
    assert.ok(hasIndex(wrIdx, { 'photo.sha256': 1 }));
    assert.ok(hasIndex(wrIdx, { assignedCollector: 1, taskStatus: 1, updatedAt: -1 }));

    const sbIdx = await SmartBin.collection.indexes();
    assert.ok(hasIndex(sbIdx, { geo: '2dsphere' }));
    assert.ok(hasIndex(sbIdx, { apiKeyHash: 1 }));
    assert.ok(hasIndex(sbIdx, { assignedCollector: 1, fillPercentage: -1 }));

    const rtIdx = await RefreshToken.collection.indexes();
    assert.ok(hasIndex(rtIdx, { tokenHash: 1 }));
    assert.ok(hasIndex(rtIdx, { expiresAt: 1 }));
    assert.ok(hasIndex(rtIdx, { user: 1, revokedAt: 1 }));
    assert.ok(hasIndex(rtIdx, { family: 1 }));

    const nIdx = await Notification.collection.indexes();
    assert.ok(hasIndex(nIdx, { user: 1, read: 1, createdAt: -1 }));
    assert.ok(hasIndex(nIdx, { createdAt: 1 }));
  });
});
