import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import app from './helpers/app.js';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import { createAndLoginUser } from './helpers/auth.js';
import SmartBin from '../models/SmartBin.js';

describe('P1-T9 rate-limit tiers', () => {
  const saved = { ...process.env };

  before(async () => {
    await connectDb();
  });

  beforeEach(async () => {
    await clearDb();
    process.env.RATE_LIMIT_TEST = 'true';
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

  it('11th failed login for one email returns 429 RATE_LIMITED with RateLimit-* headers while another email works', async () => {
    await createAndLoginUser({ email: 'target@ecotrack.local', password: 'Password@123' });
    await createAndLoginUser({ email: 'other@ecotrack.local', password: 'Password@123' });

    for (let i = 0; i < 10; i++) {
      const r = await request(app).post('/api/auth/login').send({ email: 'target@ecotrack.local', password: 'wrong' });
      assert.equal(r.status, 401);
    }

    const r11 = await request(app).post('/api/auth/login').send({ email: 'target@ecotrack.local', password: 'wrong' });
    assert.equal(r11.status, 429);
    assert.equal(r11.body.code, 'RATE_LIMITED');
    assert.ok(r11.headers['ratelimit'] || r11.headers['ratelimit-limit']);

    const other = await request(app).post('/api/auth/login').send({ email: 'other@ecotrack.local', password: 'Password@123' });
    assert.equal(other.status, 200);
  });

  it('ingest limiter keys on binId and ignores X-Forwarded-For when TRUST_PROXY is false', async () => {
    process.env.RATE_INGEST_MAX = '2';
    const { token: adminToken } = await createAndLoginUser({ role: 'admin' });
    const b1 = await SmartBin.create({ binId: 'BIN-RL1', name: 'RL1', location: { lat: 18.4, lng: 79.1 } });
    const b2 = await SmartBin.create({ binId: 'BIN-RL2', name: 'RL2', location: { lat: 18.41, lng: 79.11 } });
    const k1 = (await request(app).post(`/api/bins/${b1._id}/rotate-key`).set('Authorization', `Bearer ${adminToken}`)).body.key;
    const k2 = (await request(app).post(`/api/bins/${b2._id}/rotate-key`).set('Authorization', `Bearer ${adminToken}`)).body.key;

    await request(app).post('/api/bins/ingest').set('x-device-key', k1).send({ binId: 'BIN-RL1', fillPercentage: 10 });
    await request(app).post('/api/bins/ingest').set('x-device-key', k1).send({ binId: 'BIN-RL1', fillPercentage: 20 });
    const r3 = await request(app).post('/api/bins/ingest').set('x-device-key', k1).set('X-Forwarded-For', '1.2.3.4').send({ binId: 'BIN-RL1', fillPercentage: 30 });
    assert.equal(r3.status, 429);

    const otherBin = await request(app).post('/api/bins/ingest').set('x-device-key', k2).send({ binId: 'BIN-RL2', fillPercentage: 10 });
    assert.equal(otherBin.status, 200);
  });
});
