import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import request from 'supertest';
import app from './helpers/app.js';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import { createAndLoginUser } from './helpers/auth.js';
import Incident from '../models/Incident.js';
import WasteReport from '../models/WasteReport.js';
import Collector from '../models/Collector.js';
import { attachReport } from '../services/incidentService.js';
import { reviewIncident, assignIncident, collectorUpdateStatus } from '../services/workflow.js';
import { finalize } from '../services/completionService.js';

async function pngBuf() {
  return sharp({ create: { width: 24, height: 24, channels: 3, background: { r: 22, g: 163, b: 74 } } }).png().toBuffer();
}

describe('P2-T6 geofenced completion, verification and reopen', () => {
  before(async () => {
    await connectDb();
    await Incident.createIndexes();
  });

  beforeEach(async () => {
    await clearDb();
  });

  after(async () => {
    await closeDb();
  });

  async function setupInProgress({ lat = 18.4386, lng = 79.1288 } = {}) {
    const { user: citizen, token: citizenToken } = await createAndLoginUser({ role: 'citizen' });
    const { user: admin } = await createAndLoginUser({ role: 'admin' });
    const { user: collector, token: collectorToken } = await createAndLoginUser({ role: 'collector' });

    const rep = await WasteReport.create({
      citizen: citizen._id,
      category: 'Plastic',
      description: 'Geofence test',
      photo: { url: '/uploads/00000000-0000-4000-8000-000000000040.jpg', storage: 'local' },
      capture: { source: 'live-camera', capturedAt: new Date(), lat, lng, verified: true },
      geo: { type: 'Point', coordinates: [lng, lat] },
    });
    const inc = await attachReport(rep);
    await reviewIncident(inc._id, { decision: 'approve', by: admin._id });
    await assignIncident(inc._id, { collectorId: collector._id, by: admin._id });
    await collectorUpdateStatus(rep._id, { collector, next: 'In Progress' });
    return { citizen, citizenToken, admin, collector, collectorToken, rep, inc };
  }

  it('rejects collector 500m away with 422 GEOFENCE_FAILED and different collector with 403', async () => {
    const { collectorToken, inc, rep } = await setupInProgress();
    const { token: otherToken } = await createAndLoginUser({ role: 'collector' });
    const img = await pngBuf();

    // Other collector -> 403
    const rOther = await request(app)
      .post(`/api/collector/incidents/${inc._id}/complete`)
      .set('Authorization', `Bearer ${otherToken}`)
      .field('captureSource', 'live-camera')
      .field('capturedAt', new Date().toISOString())
      .field('lat', '18.4386')
      .field('lng', '79.1288')
      .attach('photo', img, { filename: 'p.png', contentType: 'image/png' });
    assert.equal(rOther.status, 403);

    // 500m away (~0.0045 deg lat) -> 422 GEOFENCE_FAILED
    const rFar = await request(app)
      .post(`/api/collector/tasks/${rep._id}/complete`)
      .set('Authorization', `Bearer ${collectorToken}`)
      .field('captureSource', 'live-camera')
      .field('capturedAt', new Date().toISOString())
      .field('lat', '18.4431')
      .field('lng', '79.1288')
      .attach('photo', img, { filename: 'p.png', contentType: 'image/png' });
    assert.equal(rFar.status, 422);
    assert.equal(rFar.body.code, 'GEOFENCE_FAILED');
    assert.ok(rFar.body.distanceM > 400);
  });

  it('completes within geofence -> Pending Verification, second completion -> 409, non-owner verify -> 403, reopen -> Reopened', async () => {
    const { citizenToken, collectorToken, inc, rep } = await setupInProgress();
    const { token: strangerToken } = await createAndLoginUser({ role: 'citizen' });
    const img = await pngBuf();

    const rOk = await request(app)
      .post(`/api/collector/incidents/${inc._id}/complete`)
      .set('Authorization', `Bearer ${collectorToken}`)
      .field('captureSource', 'live-camera')
      .field('capturedAt', new Date().toISOString())
      .field('lat', '18.4386')
      .field('lng', '79.1288')
      .attach('photo', img, { filename: 'p.png', contentType: 'image/png' });
    assert.equal(rOk.status, 200);
    assert.equal(rOk.body.incident.status, 'Pending Verification');

    // Second completion -> 409
    const rDup = await request(app)
      .post(`/api/collector/incidents/${inc._id}/complete`)
      .set('Authorization', `Bearer ${collectorToken}`)
      .field('captureSource', 'live-camera')
      .field('capturedAt', new Date().toISOString())
      .field('lat', '18.4386')
      .field('lng', '79.1288')
      .attach('photo', img, { filename: 'p.png', contentType: 'image/png' });
    assert.equal(rDup.status, 409);

    // Non-owner -> 403
    const rStranger = await request(app)
      .post(`/api/reports/${rep._id}/verify`)
      .set('Authorization', `Bearer ${strangerToken}`)
      .field('action', 'confirm');
    assert.equal(rStranger.status, 403);

    // Owner reopens -> Reopened with reopenCount 1
    const rReopen = await request(app)
      .post(`/api/reports/${rep._id}/verify`)
      .set('Authorization', `Bearer ${citizenToken}`)
      .field('action', 'reopen')
      .field('reason', 'Trash is still piled up on the corner');
    assert.equal(rReopen.status, 200);
    assert.equal(rReopen.body.report.status, 'Reopened');
    assert.equal(rReopen.body.report.reopenCount, 1);

    const incAfter = await Incident.findById(inc._id);
    assert.equal(incAfter.status, 'Reopened');
    assert.equal(incAfter.reopenCount, 1);
    assert.equal(incAfter.completionHistory.length, 1);
  });

  it('completedCount increments exactly once even when finalize runs twice', async () => {
    const { collector, collectorToken, inc } = await setupInProgress();
    const img = await pngBuf();

    await request(app)
      .post(`/api/collector/incidents/${inc._id}/complete`)
      .set('Authorization', `Bearer ${collectorToken}`)
      .field('captureSource', 'live-camera')
      .field('capturedAt', new Date().toISOString())
      .field('lat', '18.4386')
      .field('lng', '79.1288')
      .attach('photo', img, { filename: 'p.png', contentType: 'image/png' });

    await finalize(inc._id, 'auto-closed');
    await assert.rejects(() => finalize(inc._id, 'auto-closed'), { errorCode: 'INVALID_TRANSITION' });

    const cDoc = await Collector.findOne({ user: collector._id });
    assert.equal(cDoc.completedCount, 1);
  });
});
