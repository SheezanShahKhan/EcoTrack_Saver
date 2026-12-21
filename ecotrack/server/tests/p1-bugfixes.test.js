import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import app from './helpers/app.js';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import { createAndLoginUser } from './helpers/auth.js';
import { httpError } from '../utils/helpers.js';
import { errorHandler } from '../middleware/error.js';
import { str, oid, oneOf, csvIn, num, escapeRegex } from '../utils/sanitize.js';
import SmartBin from '../models/SmartBin.js';

describe('P1-T4 bugfixes', () => {
  before(async () => {
    await connectDb();
  });

  beforeEach(async () => {
    await clearDb();
  });

  after(async () => {
    await closeDb();
  });

  it('a: httpError and errorHandler emit code and extra only when provided', () => {
    const e1 = httpError(400, 'Plain');
    let body1;
    errorHandler(e1, {}, { status: () => ({ json: (b) => { body1 = b; } }) }, () => {});
    assert.deepEqual(body1, { message: 'Plain' });

    const e2 = httpError(422, 'Geo', 'GEOFENCE_FAILED', { distanceM: 300 });
    let body2;
    errorHandler(e2, {}, { status: () => ({ json: (b) => { body2 = b; } }) }, () => {});
    assert.deepEqual(body2, { message: 'Geo', code: 'GEOFENCE_FAILED', distanceM: 300 });

    assert.equal(str({ $ne: null }), undefined);
    assert.equal(oid('invalid'), null);
    assert.equal(oneOf('Pending', ['Pending']), 'Pending');
    assert.deepEqual(csvIn('Pending,Approved', ['Pending', 'Approved']), { $in: ['Pending', 'Approved'] });
    assert.ok(Number.isNaN(num(null)));
    assert.ok(Number.isNaN(num('')));
    assert.ok(Number.isNaN(num([])));
    assert.equal(escapeRegex('a.b*'), 'a\\.b\\*');
  });

  it('b: app sets trust proxy from env.TRUST_PROXY (default false)', () => {
    assert.equal(app.get('trust proxy'), false);
  });

  it('c: bin ingest stores 0 and rejects null/empty/array/boolean fillPercentage', async () => {
    process.env.DEVICE_API_KEY = 'legacy-test-key';
    await SmartBin.create({ binId: 'BIN-T4', name: 'Test Bin', location: { lat: 18.4, lng: 79.1 }, fillPercentage: 50 });

    const okRes = await request(app).post('/api/bins/ingest').set('x-device-key', 'legacy-test-key').send({ binId: 'BIN-T4', fillPercentage: 0 });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.body.bin.fillPercentage, 0);

    for (const bad of [null, '', [], false, true, {}]) {
      const res = await request(app).post('/api/bins/ingest').set('x-device-key', 'legacy-test-key').send({ binId: 'BIN-T4', fillPercentage: bad });
      assert.equal(res.status, 422, `expected 422 for ${JSON.stringify(bad)}`);
    }
  });
});
