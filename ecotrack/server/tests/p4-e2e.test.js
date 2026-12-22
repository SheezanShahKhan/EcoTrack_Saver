import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import request from 'supertest';
import app from './helpers/app.js';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import { createAndLoginUser } from './helpers/auth.js';
import Incident from '../models/Incident.js';
import Collector from '../models/Collector.js';

async function pngBuf() {
  return sharp({ create: { width: 32, height: 32, channels: 3, background: { r: 22, g: 163, b: 74 } } }).png().toBuffer();
}

describe('P4-T4 end-to-end lifecycle', () => {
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

  it('citizen report with capture token -> cluster -> admin assign -> collector completes -> citizen confirms -> public SLA shows it', async () => {
    const { token: citizenToken } = await createAndLoginUser({ role: 'citizen' });
    const { token: adminToken } = await createAndLoginUser({ role: 'admin' });
    const { user: collector, token: collectorToken } = await createAndLoginUser({ role: 'collector' });
    const img = await pngBuf();

    // 1. Citizen requests capture token and submits report
    const repTok = await request(app)
      .post('/api/capture/token')
      .set('Authorization', `Bearer ${citizenToken}`)
      .send({ purpose: 'report' });
    assert.equal(repTok.status, 201);

    const repRes = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${citizenToken}`)
      .field('category', 'Plastic')
      .field('description', 'E2E waste pile')
      .field('captureSource', 'live-camera')
      .field('capturedAt', new Date().toISOString())
      .field('lat', '18.4386')
      .field('lng', '79.1288')
      .field('address', 'E2E Street')
      .field('area', 'CentralWard')
      .field('captureToken', repTok.body.captureToken)
      .attach('photo', img, { filename: 'e2e.png', contentType: 'image/png' });
    assert.equal(repRes.status, 201);
    const reportId = repRes.body.report._id;
    const incidentId = repRes.body.report.incident;
    assert.ok(incidentId);
    assert.equal(repRes.body.report.capture.verified, true);
    assert.equal(repRes.body.report.capture.trust, 'attested');

    // 2. Admin approves & assigns
    const revRes = await request(app)
      .patch(`/api/admin/incidents/${incidentId}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'approve' });
    assert.equal(revRes.status, 200);

    const assignRes = await request(app)
      .patch(`/api/admin/incidents/${incidentId}/assign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ collectorId: collector._id });
    assert.equal(assignRes.status, 200);
    assert.equal(assignRes.body.incident.status, 'Assigned');

    // 3. Collector starts, gets completion capture token, and completes inside geofence
    const startRes = await request(app)
      .patch(`/api/collector/tasks/${reportId}/status`)
      .set('Authorization', `Bearer ${collectorToken}`)
      .send({ taskStatus: 'In Progress' });
    assert.equal(startRes.status, 200);

    const compTok = await request(app)
      .post('/api/capture/token')
      .set('Authorization', `Bearer ${collectorToken}`)
      .send({ purpose: 'completion', targetId: reportId });
    assert.equal(compTok.status, 201);

    const compRes = await request(app)
      .post(`/api/collector/incidents/${incidentId}/complete`)
      .set('Authorization', `Bearer ${collectorToken}`)
      .field('captureSource', 'live-camera')
      .field('capturedAt', new Date().toISOString())
      .field('lat', '18.4386')
      .field('lng', '79.1288')
      .field('captureToken', compTok.body.captureToken)
      .attach('photo', img, { filename: 'done.png', contentType: 'image/png' });
    assert.equal(compRes.status, 200);
    assert.equal(compRes.body.incident.status, 'Pending Verification');

    // 4. Citizen confirms
    const verRes = await request(app)
      .post(`/api/reports/${reportId}/verify`)
      .set('Authorization', `Bearer ${citizenToken}`)
      .field('action', 'confirm');
    assert.equal(verRes.status, 200);
    assert.equal(verRes.body.report.status, 'Completed');

    const cDoc = await Collector.findOne({ user: collector._id });
    assert.equal(cDoc.completedCount, 1);

    // 5. Public SLA reflects it
    const slaRes = await request(app).get('/api/public/sla');
    assert.equal(slaRes.status, 200);
    assert.equal(slaRes.body.totals.reportsReceived, 1);
    assert.equal(slaRes.body.totals.incidentsResolved, 1);
  });
});
