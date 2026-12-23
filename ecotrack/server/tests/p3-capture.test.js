import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import request from 'supertest';
import app from './helpers/app.js';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import { createAndLoginUser } from './helpers/auth.js';
import CaptureToken from '../models/CaptureToken.js';
import WasteReport from '../models/WasteReport.js';
import Incident from '../models/Incident.js';
import { attachReport } from '../services/incidentService.js';
import { reviewIncident, assignIncident, collectorUpdateStatus } from '../services/workflow.js';

async function pngBuf() {
  return sharp({ create: { width: 20, height: 20, channels: 3, background: { r: 22, g: 163, b: 74 } } }).png().toBuffer();
}

describe('P3-T1 single-use capture tokens', () => {
  const saved = { ...process.env };

  before(async () => {
    await connectDb();
    await Incident.createIndexes();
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

  it('rejects expired, reused, cross-user, and wrong-purpose tokens with 409 CAPTURE_TOKEN_INVALID', async () => {
    const { token: t1 } = await createAndLoginUser({ role: 'citizen' });
    const { token: t2 } = await createAndLoginUser({ role: 'citizen' });
    const img = await pngBuf();

    // Issue for user 1
    const tokRes = await request(app).post('/api/capture/token').set('Authorization', `Bearer ${t1}`).send({ purpose: 'report' });
    assert.equal(tokRes.status, 201);
    const capTok = tokRes.body.captureToken;

    // Cross-user use -> 409
    const cross = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${t2}`)
      .field('category', 'Plastic')
      .field('description', 'Cross user')
      .field('captureToken', capTok)
      .attach('photo', img, { filename: 'p.png', contentType: 'image/png' });
    assert.equal(cross.status, 409);
    assert.equal(cross.body.code, 'CAPTURE_TOKEN_INVALID');

    // Two concurrent submissions with same token -> exactly 1 succeeds, 1 gets 409
    const [a, b] = await Promise.all([
      request(app)
        .post('/api/reports')
        .set('Authorization', `Bearer ${t1}`)
        .field('category', 'Plastic')
        .field('description', 'Race A')
        .field('captureSource', 'live-camera')
        .field('capturedAt', new Date().toISOString())
        .field('lat', '18.4386')
        .field('lng', '79.1288')
        .field('captureToken', capTok)
        .attach('photo', img, { filename: 'a.png', contentType: 'image/png' }),
      request(app)
        .post('/api/reports')
        .set('Authorization', `Bearer ${t1}`)
        .field('category', 'Plastic')
        .field('description', 'Race B')
        .field('captureSource', 'live-camera')
        .field('capturedAt', new Date().toISOString())
        .field('lat', '18.4386')
        .field('lng', '79.1288')
        .field('captureToken', capTok)
        .attach('photo', img, { filename: 'b.png', contentType: 'image/png' }),
    ]);
    const statuses = [a.status, b.status].sort();
    assert.deepEqual(statuses, [201, 409]);

    // Expired token -> 409
    const tok2 = await request(app).post('/api/capture/token').set('Authorization', `Bearer ${t1}`).send({ purpose: 'report' });
    await CaptureToken.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const expRes = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${t1}`)
      .field('category', 'Plastic')
      .field('description', 'Expired')
      .field('captureToken', tok2.body.captureToken)
      .attach('photo', img, { filename: 'e.png', contentType: 'image/png' });
    assert.equal(expRes.status, 409);
    assert.equal(expRes.body.code, 'CAPTURE_TOKEN_INVALID');
  });

  it('rejects report-purpose token used for completion, and report-only mode records no-token flag', async () => {
    const { user: citizen, token: cTok } = await createAndLoginUser({ role: 'citizen' });
    const { user: admin } = await createAndLoginUser({ role: 'admin' });
    const { user: collector, token: colTok } = await createAndLoginUser({ role: 'collector' });
    const img = await pngBuf();

    const rep = await WasteReport.create({
      citizen: citizen._id,
      category: 'Plastic',
      description: 'Purpose test',
      photo: { url: '/uploads/00000000-0000-4000-8000-000000000070.jpg', storage: 'local' },
      capture: { source: 'live-camera', capturedAt: new Date(), lat: 18.4386, lng: 79.1288, verified: true },
      geo: { type: 'Point', coordinates: [79.1288, 18.4386] },
    });
    const inc = await attachReport(rep);
    await reviewIncident(inc._id, { decision: 'approve', by: admin._id });
    await assignIncident(inc._id, { collectorId: collector._id, by: admin._id });
    await collectorUpdateStatus(rep._id, { collector, next: 'In Progress' });

    const repTok = await request(app).post('/api/capture/token').set('Authorization', `Bearer ${cTok}`).send({ purpose: 'report' });
    const compRes = await request(app)
      .post(`/api/collector/tasks/${rep._id}/complete`)
      .set('Authorization', `Bearer ${colTok}`)
      .field('captureSource', 'live-camera')
      .field('capturedAt', new Date().toISOString())
      .field('lat', '18.4386')
      .field('lng', '79.1288')
      .field('captureToken', repTok.body.captureToken)
      .attach('photo', img, { filename: 'c.png', contentType: 'image/png' });
    assert.equal(compRes.status, 409);
    assert.equal(compRes.body.code, 'CAPTURE_TOKEN_INVALID');

    process.env.CAPTURE_TOKEN_MODE = 'report-only';
    const noTokRes = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${cTok}`)
      .field('category', 'Plastic')
      .field('description', 'Report only no token')
      .field('captureSource', 'live-camera')
      .field('capturedAt', new Date().toISOString())
      .field('lat', '18.4386')
      .field('lng', '79.1288')
      .attach('photo', img, { filename: 'ro.png', contentType: 'image/png' });
    assert.equal(noTokRes.status, 201);
    assert.ok(noTokRes.body.report.capture.flags.includes('no-token'));
    assert.equal(noTokRes.body.report.capture.trust, 'unattested');
  });
});
