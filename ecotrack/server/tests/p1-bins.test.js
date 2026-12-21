import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import app from './helpers/app.js';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import { createAndLoginUser } from './helpers/auth.js';
import SmartBin from '../models/SmartBin.js';
import Notification from '../models/Notification.js';

describe('P1-T7 per-bin device keys and oscillation detection', () => {
  const saved = { ...process.env };

  before(async () => {
    await connectDb();
  });

  beforeEach(async () => {
    await clearDb();
  });

  afterEach(() => {
    for (const k of Object.keys(process.env)) {
      if (!(k in saved)) delete process.env[k];
    }
    Object.assign(process.env, saved);
  });

  after(async () => {
    await closeDb();
  });

  it('rotates per-bin key, binds to binId, and revokes cleanly with identical 401 message', async () => {
    const { token: adminToken } = await createAndLoginUser({ role: 'admin' });
    const binA = await SmartBin.create({ binId: 'BIN-A', name: 'Bin A', location: { lat: 18.4, lng: 79.1 } });
    const binB = await SmartBin.create({ binId: 'BIN-B', name: 'Bin B', location: { lat: 18.41, lng: 79.11 } });

    const rot = await request(app).post(`/api/bins/${binA._id}/rotate-key`).set('Authorization', `Bearer ${adminToken}`);
    assert.equal(rot.status, 200);
    assert.ok(rot.body.key.startsWith('ecb_'));
    assert.equal(rot.body.prefix, rot.body.key.slice(0, 12));

    // Bin A key works for Bin A
    const okA = await request(app).post('/api/bins/ingest').set('x-device-key', rot.body.key).send({ binId: 'BIN-A', fillPercentage: 0 });
    assert.equal(okA.status, 200);
    assert.equal(okA.body.bin.fillPercentage, 0);

    // Bin A key cannot ingest for Bin B
    const cross = await request(app).post('/api/bins/ingest').set('x-device-key', rot.body.key).send({ binId: 'BIN-B', fillPercentage: 50 });
    assert.equal(cross.status, 401);
    assert.equal(cross.body.code, 'DEVICE_KEY_INVALID');

    // Unknown key has identical message
    const unknown = await request(app).post('/api/bins/ingest').set('x-device-key', 'ecb_unknown').send({ binId: 'BIN-A', fillPercentage: 50 });
    assert.equal(unknown.status, 401);
    assert.equal(unknown.body.message, cross.body.message);

    // Revoke key -> 401 with identical message
    const rev = await request(app).post(`/api/bins/${binA._id}/revoke-key`).set('Authorization', `Bearer ${adminToken}`);
    assert.equal(rev.status, 200);
    const afterRev = await request(app).post('/api/bins/ingest').set('x-device-key', rot.body.key).send({ binId: 'BIN-A', fillPercentage: 10 });
    assert.equal(afterRev.status, 401);
    assert.equal(afterRev.body.message, unknown.body.message);
  });

  it('rejects legacy DEVICE_API_KEY by default unless LEGACY_DEVICE_KEY_ENABLED=true', async () => {
    process.env.DEVICE_API_KEY = 'legacy-key-123';
    delete process.env.LEGACY_DEVICE_KEY_ENABLED;
    await SmartBin.create({ binId: 'BIN-LEG', name: 'Legacy', location: { lat: 18.4, lng: 79.1 } });

    const r1 = await request(app).post('/api/bins/ingest').set('x-device-key', 'legacy-key-123').send({ binId: 'BIN-LEG', fillPercentage: 40 });
    assert.equal(r1.status, 401);

    process.env.LEGACY_DEVICE_KEY_ENABLED = 'true';
    const r2 = await request(app).post('/api/bins/ingest').set('x-device-key', 'legacy-key-123').send({ binId: 'BIN-LEG', fillPercentage: 40 });
    assert.equal(r2.status, 200);
  });

  it('flags oscillating fault on 20->80->20->80->20 and suppresses bin_alert fan-out', async () => {
    const { token: adminToken } = await createAndLoginUser({ role: 'admin' });
    const bin = await SmartBin.create({ binId: 'BIN-OSC', name: 'Osc Bin', location: { lat: 18.4, lng: 79.1 }, fillPercentage: 10 });
    const rot = await request(app).post(`/api/bins/${bin._id}/rotate-key`).set('Authorization', `Bearer ${adminToken}`);
    const key = rot.body.key;

    for (const v of [20, 80, 20, 80, 20, 80]) {
      const r = await request(app).post('/api/bins/ingest').set('x-device-key', key).send({ binId: 'BIN-OSC', fillPercentage: v });
      assert.equal(r.status, 200);
    }

    const updated = await SmartBin.findById(bin._id);
    assert.equal(updated.fault.state, 'oscillating');

    const alerts = await Notification.find({ type: 'bin_alert' });
    // After the 3rd reversal, fault is oscillating so the final 20->80 sends no alert
    assert.equal(alerts.length, 2);

    const faults = await Notification.find({ type: 'bin_fault' });
    assert.equal(faults.length, 1);
  });
});
