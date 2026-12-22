import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import request from 'supertest';
import app from './helpers/app.js';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import { createAndLoginUser } from './helpers/auth.js';
import WasteReport from '../models/WasteReport.js';
import Incident from '../models/Incident.js';
import { attachReport } from '../services/incidentService.js';
import { reviewIncident, assignIncident, collectorUpdateStatus } from '../services/workflow.js';

async function pngBuf() {
  return sharp({ create: { width: 20, height: 20, channels: 3, background: { r: 22, g: 163, b: 74 } } }).png().toBuffer();
}

describe('P3-T6 idempotency via clientRequestId', () => {
  before(async () => {
    await connectDb();
    await Promise.all([Incident.createIndexes(), WasteReport.createIndexes()]);
  });

  beforeEach(async () => {
    await clearDb();
  });

  after(async () => {
    await closeDb();
  });

  it('replays completion with same clientRequestId and returns replayed:true', async () => {
    const { user: citizen } = await createAndLoginUser({ role: 'citizen' });
    const { user: admin } = await createAndLoginUser({ role: 'admin' });
    const { user: collector, token: colTok } = await createAndLoginUser({ role: 'collector' });
    const img = await pngBuf();

    const rep = await WasteReport.create({
      citizen: citizen._id,
      category: 'Plastic',
      description: 'Idempotency test',
      photo: { url: '/uploads/00000000-0000-4000-8000-000000000095.jpg', storage: 'local' },
      capture: { source: 'live-camera', capturedAt: new Date(), lat: 18.4386, lng: 79.1288, verified: true },
      geo: { type: 'Point', coordinates: [79.1288, 18.4386] },
    });
    const inc = await attachReport(rep);
    await reviewIncident(inc._id, { decision: 'approve', by: admin._id });
    await assignIncident(inc._id, { collectorId: collector._id, by: admin._id });
    await collectorUpdateStatus(rep._id, { collector, next: 'In Progress' });

    const clientRequestId = 'req-idemp-001';
    const r1 = await request(app)
      .post(`/api/collector/tasks/${rep._id}/complete`)
      .set('Authorization', `Bearer ${colTok}`)
      .field('captureSource', 'live-camera')
      .field('capturedAt', new Date().toISOString())
      .field('lat', '18.4386')
      .field('lng', '79.1288')
      .field('offlineQueued', 'true')
      .field('clientRequestId', clientRequestId)
      .attach('photo', img, { filename: 'c.png', contentType: 'image/png' });
    assert.equal(r1.status, 200);
    assert.equal(r1.body.replayed, undefined);

    const r2 = await request(app)
      .post(`/api/collector/tasks/${rep._id}/complete`)
      .set('Authorization', `Bearer ${colTok}`)
      .field('captureSource', 'live-camera')
      .field('capturedAt', new Date().toISOString())
      .field('lat', '18.4386')
      .field('lng', '79.1288')
      .field('offlineQueued', 'true')
      .field('clientRequestId', clientRequestId)
      .attach('photo', img, { filename: 'c.png', contentType: 'image/png' });
    assert.equal(r2.status, 200);
    assert.equal(r2.body.replayed, true);
  });
});
