import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import sharp from 'sharp';
import request from 'supertest';
import app from '../helpers/app.js';
import { connectDb, clearDb, closeDb } from '../helpers/db.js';
import { createAndLoginUser } from '../helpers/auth.js';
import Incident from '../../models/Incident.js';
import { clearJobs } from '../../services/aiJobs.js';
import { startGeocodeWorker, stopGeocodeWorker, getGeocodeWorkerStatus } from '../../services/geocodeWorker.js';

function deepScan(obj, keyPattern, valPattern, hits = []) {
  if (obj === null || obj === undefined) return hits;
  if (typeof obj === 'string') {
    const isIsoDate = /^\d{4}-\d{2}-\d{2}(T|\b)/.test(obj);
    if (!isIsoDate && valPattern.test(obj)) hits.push(`val:${obj}`);
    return hits;
  }
  if (typeof obj !== 'object') return hits;
  for (const [k, v] of Object.entries(obj)) {
    if (keyPattern.test(k)) hits.push(`key:${k}`);
    deepScan(v, keyPattern, valPattern, hits);
  }
  return hits;
}

describe('Phase 4 QA adversarial checks', () => {
  const saved = { ...process.env };

  before(async () => {
    await connectDb();
  });

  beforeEach(async () => {
    await clearDb();
    clearJobs();
    stopGeocodeWorker();
  });

  afterEach(() => {
    clearJobs();
    stopGeocodeWorker();
    for (const k of Object.keys(process.env)) {
      if (!(k in saved)) delete process.env[k];
    }
    Object.assign(process.env, saved);
  });

  after(async () => {
    await closeDb();
  });

  it('4.1-4.3: public SLA has no PII/coords in keys or values, suppresses small areas completely, and sets Cache-Control public max-age=60', async () => {
    const now = new Date();
    // 5 incidents in BigWard (above default PUBLIC_MIN_GROUP_SIZE=5)
    await Incident.insertMany(
      Array.from({ length: 5 }, (_, i) => ({
        code: `INC-BIG-${i}`,
        category: 'Plastic',
        area: 'BigWard',
        status: 'Completed',
        geo: { type: 'Point', coordinates: [79.1288, 18.4386] },
        firstReportAt: now,
        sla: { startAt: new Date(now.getTime() - 3600000), dueAt: new Date(now.getTime() + 3600000), resolvedAt: now },
      })),
    );
    // 3 incidents in SecretTinyWard (below PUBLIC_MIN_GROUP_SIZE)
    await Incident.insertMany(
      Array.from({ length: 3 }, (_, i) => ({
        code: `INC-TINY-${i}`,
        category: 'Organic',
        area: 'SecretTinyWard',
        status: 'Pending',
        geo: { type: 'Point', coordinates: [79.2222, 18.5555] },
        firstReportAt: now,
        sla: { startAt: now, dueAt: new Date(now.getTime() + 3600000) },
      })),
    );

    const res = await request(app).get('/api/public/sla');
    assert.equal(res.status, 200);
    assert.match(res.headers['cache-control'] || '', /public/);
    assert.match(res.headers['cache-control'] || '', /max-age=60/);

    const piiHits = deepScan(
      res.body,
      /email|phone|citizen|user|photo|address|coordinates|^lat$|^lng$/i,
      /([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|\+?\d[\d\s-]{8,}\d|18\.4386|79\.1288|18\.5555|79\.2222)/i,
    );
    assert.deepEqual(piiHits, []);
    assert.equal(JSON.stringify(res.body).includes('SecretTinyWard'), false);
    assert.ok(res.body.suppressed >= 1);
    assert.ok(res.body.byArea.some((a) => a.name === 'BigWard'));
  });

  it('4.4: POST /api/ai/jobs rejects polyglot (415), >10MB/20MB file (413), unauthenticated (401), and collector role (403)', async () => {
    const { token: citizenToken } = await createAndLoginUser({ role: 'citizen' });
    const { token: collectorToken } = await createAndLoginUser({ role: 'collector' });
    const validImg = await sharp({ create: { width: 16, height: 16, channels: 3, background: { r: 10, g: 120, b: 40 } } }).png().toBuffer();

    // No auth -> 401
    const rNoAuth = await request(app)
      .post('/api/ai/jobs')
      .attach('image', validImg, { filename: 'ok.png', contentType: 'image/png' });
    assert.equal(rNoAuth.status, 401);

    // Collector role -> 403
    const rCollector = await request(app)
      .post('/api/ai/jobs')
      .set('Authorization', `Bearer ${collectorToken}`)
      .attach('image', validImg, { filename: 'ok.png', contentType: 'image/png' });
    assert.equal(rCollector.status, 403);

    // HTML disguised as JPEG -> 415
    const htmlPolyglot = Buffer.from('<html><body><script>alert(1)</script></body></html>');
    const rPoly = await request(app)
      .post('/api/ai/jobs')
      .set('Authorization', `Bearer ${citizenToken}`)
      .attach('image', htmlPolyglot, { filename: 'evil.jpg', contentType: 'image/jpeg' });
    assert.equal(rPoly.status, 415);

    // 20 MB file -> 413
    const bigBuf = Buffer.alloc(20 * 1024 * 1024, 0x41);
    const rBig = await request(app)
      .post('/api/ai/jobs')
      .set('Authorization', `Bearer ${citizenToken}`)
      .attach('image', bigBuf, { filename: 'huge.jpg', contentType: 'image/jpeg' });
    assert.equal(rBig.status, 413);
  });

  it('4.5: guessing 100 random job IDs never returns 200', async () => {
    const { token } = await createAndLoginUser({ role: 'citizen' });
    for (let i = 0; i < 100; i++) {
      const guess = crypto.randomBytes(16).toString('hex');
      const r = await request(app)
        .get(`/api/ai/jobs/${guess}`)
        .set('Authorization', `Bearer ${token}`);
      assert.ok(r.status === 403 || r.status === 404, `unexpected status ${r.status}`);
    }
  });

  it('4.8: startGeocodeWorker does not start when GEOCODE_WORKER is unset/false', () => {
    delete process.env.GEOCODE_WORKER;
    const started = startGeocodeWorker();
    assert.equal(started, false);
    assert.equal(getGeocodeWorkerStatus().enabled, false);
  });

  it('4.10: GET /api/geo/reverse rejects out-of-range and NaN coordinates with 400/422', async () => {
    const { token } = await createAndLoginUser({ role: 'citizen' });

    const rRange = await request(app)
      .get('/api/geo/reverse?lat=999&lng=79.1')
      .set('Authorization', `Bearer ${token}`);
    assert.ok(rRange.status === 400 || rRange.status === 422, `got ${rRange.status}`);

    const rNaN = await request(app)
      .get('/api/geo/reverse?lat=abc&lng=79.1')
      .set('Authorization', `Bearer ${token}`);
    assert.ok(rNaN.status === 400 || rNaN.status === 422, `got ${rNaN.status}`);

    const rMissing = await request(app)
      .get('/api/geo/reverse')
      .set('Authorization', `Bearer ${token}`);
    assert.ok(rMissing.status === 400 || rMissing.status === 422, `got ${rMissing.status}`);
  });
});
