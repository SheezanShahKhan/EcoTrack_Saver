import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import request from 'supertest';
import app from './helpers/app.js';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import { createAndLoginUser } from './helpers/auth.js';
import GeocodeCache from '../models/GeocodeCache.js';
import { enqueueGeocode } from '../services/geocode.js';
import { processOne, stopGeocodeWorker } from '../services/geocodeWorker.js';

describe('P4-T2 geocode cache and worker (real local HTTP server)', () => {
  const saved = { ...process.env };
  let server;
  let baseUrl;
  let httpCalls = 0;
  let mode = 'ok';

  before(async () => {
    await connectDb();
    await GeocodeCache.createIndexes();
    server = http.createServer((req, res) => {
      httpCalls++;
      if (mode === '500') {
        res.writeHead(500);
        res.end('Upstream error');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        display_name: '123 Eco Lane, Karimnagar',
        address: { suburb: 'Karimnagar', city: 'Karimnagar' },
      }));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  beforeEach(async () => {
    await clearDb();
    stopGeocodeWorker();
    httpCalls = 0;
    mode = 'ok';
    process.env.GEOCODER_URL = baseUrl;
    process.env.NOMINATIM_MIN_INTERVAL_MS = '1100';
  });

  afterEach(() => {
    stopGeocodeWorker();
    for (const k of Object.keys(process.env)) {
      if (!(k in saved)) delete process.env[k];
    }
    Object.assign(process.env, saved);
  });

  after(async () => {
    await new Promise((r) => server.close(r));
    await closeDb();
  });

  it('spaces 20 queued lookups >= 19s apart using fake clock and cache hit makes 0 HTTP calls', async () => {
    const { token } = await createAndLoginUser({ role: 'citizen' });
    let fakeTime = Date.now() + 1000;
    const now = () => fakeTime;
    const sleep = async (ms) => { fakeTime += ms; };

    for (let i = 0; i < 20; i++) {
      await enqueueGeocode({ lat: 18.4 + i * 0.01, lng: 79.1 });
    }
    const startTime = fakeTime;
    for (let i = 0; i < 20; i++) {
      const r = await processOne({ now, sleep });
      assert.equal(r.processed, true);
      assert.equal(r.status, 'ok');
    }
    assert.ok(fakeTime - startTime >= 19 * 1100);
    assert.equal(httpCalls, 20);

    // Cache hit performs 0 HTTP calls
    const res = await request(app).get('/api/geo/reverse?lat=18.4000&lng=79.1000').set('Authorization', `Bearer ${token}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.available, true);
    assert.equal(res.body.cached, true);
    assert.equal(res.body.address, '123 Eco Lane, Karimnagar');
    assert.equal(httpCalls, 20);
  });

  it('HTTP 500 results in failed status after retries and GET /geo/reverse returns address: null', async () => {
    const { token } = await createAndLoginUser({ role: 'citizen' });
    mode = '500';
    let fakeTime = Date.now() + 1000;
    const now = () => fakeTime;
    const sleep = async (ms) => { fakeTime += ms; };

    await enqueueGeocode({ lat: 18.9, lng: 79.9 });
    // 3 attempts (retries advance fakeTime past 30s * attempts)
    await processOne({ now, sleep });
    fakeTime += 60000;
    await processOne({ now, sleep });
    fakeTime += 120000;
    const r3 = await processOne({ now, sleep });
    assert.equal(r3.status, 'failed');

    const res = await request(app).get('/api/geo/reverse?lat=18.9&lng=79.9').set('Authorization', `Bearer ${token}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.available, false);
    assert.equal(res.body.address, null);
    assert.equal(res.body.cached, true);
  });
});
