import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { connectDb, closeDb } from './helpers/db.js';
import Incident from '../models/Incident.js';
import WasteReport, { STATUSES } from '../models/WasteReport.js';
import PickupRequest from '../models/PickupRequest.js';

describe('P2-T1 models and indexes', () => {
  before(async () => {
    await connectDb();
  });

  after(async () => {
    await closeDb();
  });

  it('STATUSES includes Pending Verification and Reopened', () => {
    assert.ok(STATUSES.includes('Pending Verification'));
    assert.ok(STATUSES.includes('Reopened'));
  });

  it('Incident auto-generates INC- code on validate', async () => {
    const inc = new Incident({ category: 'Plastic', firstReportAt: new Date() });
    await inc.validate();
    assert.ok(inc.code.startsWith('INC-'));
  });

  it('creates all P2 indexes listed in ARCHITECTURE §2.11', async () => {
    await Promise.all([
      Incident.createIndexes(),
      WasteReport.createIndexes(),
      PickupRequest.createIndexes(),
    ]);

    const hasIndex = (indexes, keys) => indexes.some((idx) => JSON.stringify(idx.key) === JSON.stringify(keys));

    const incIdx = await Incident.collection.indexes();
    assert.ok(hasIndex(incIdx, { geo: '2dsphere' }));
    assert.ok(hasIndex(incIdx, { status: 1, priorityScore: -1 }));
    assert.ok(hasIndex(incIdx, { assignedCollector: 1, status: 1, priorityScore: -1 }));
    assert.ok(hasIndex(incIdx, { category: 1, status: 1, firstReportAt: -1 }));
    assert.ok(hasIndex(incIdx, { 'sla.dueAt': 1 }));
    assert.ok(hasIndex(incIdx, { 'verification.dueAt': 1 }));
    assert.ok(hasIndex(incIdx, { createdAt: -1, _id: -1 }));

    const wrIdx = await WasteReport.collection.indexes();
    assert.ok(hasIndex(wrIdx, { status: 1, 'verification.dueAt': 1 }));

    const prIdx = await PickupRequest.collection.indexes();
    assert.ok(hasIndex(prIdx, { assignedCollector: 1, status: 1 }));
  });
});
