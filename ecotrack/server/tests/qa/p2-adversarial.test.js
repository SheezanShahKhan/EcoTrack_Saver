import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';
import request from 'supertest';
import app from '../helpers/app.js';
import { connectDb, clearDb, closeDb } from '../helpers/db.js';
import { createAndLoginUser } from '../helpers/auth.js';
import Incident from '../../models/Incident.js';
import WasteReport from '../../models/WasteReport.js';
import Collector from '../../models/Collector.js';
import PickupRequest from '../../models/PickupRequest.js';
import { attachReport } from '../../services/incidentService.js';
import { reviewIncident, assignIncident, collectorUpdateStatus, transitionIncident } from '../../services/workflow.js';
import { verificationSweep, reconcileSweep } from '../../services/slaService.js';

const execFileAsync = promisify(execFile);

async function pngBuf() {
  return sharp({ create: { width: 24, height: 24, channels: 3, background: { r: 22, g: 163, b: 74 } } }).png().toBuffer();
}

describe('QA Phase 2 adversarial suite', () => {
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

  async function setupInProgress({ lat = 18.4386, lng = 79.1288 } = {}) {
    const { user: citizen, token: citizenToken } = await createAndLoginUser({ role: 'citizen' });
    const { user: admin, token: adminToken } = await createAndLoginUser({ role: 'admin' });
    const { user: collector, token: collectorToken } = await createAndLoginUser({ role: 'collector' });

    const rep = await WasteReport.create({
      citizen: citizen._id,
      category: 'Plastic',
      description: 'QA P2 test',
      photo: { url: '/uploads/00000000-0000-4000-8000-000000000090.jpg', storage: 'local' },
      capture: { source: 'live-camera', capturedAt: new Date(), lat, lng, verified: true },
      geo: { type: 'Point', coordinates: [lng, lat] },
    });
    const inc = await attachReport(rep);
    await reviewIncident(inc._id, { decision: 'approve', by: admin._id });
    await assignIncident(inc._id, { collectorId: collector._id, by: admin._id });
    await collectorUpdateStatus(rep._id, { collector, next: 'In Progress' });
    return { citizen, citizenToken, admin, adminToken, collector, collectorToken, rep, inc };
  }

  it('2.1 & 2.2: geofence failure leaves incident unchanged; missing GPS -> GEOFENCE_NO_GPS; accuracy 500m -> GPS_ACCURACY_LOW', async () => {
    const { collectorToken, inc } = await setupInProgress();
    const img = await pngBuf();

    const rFar = await request(app)
      .post(`/api/collector/incidents/${inc._id}/complete`)
      .set('Authorization', `Bearer ${collectorToken}`)
      .field('captureSource', 'live-camera')
      .field('capturedAt', new Date().toISOString())
      .field('lat', '18.4431')
      .field('lng', '79.1288')
      .attach('photo', img, { filename: 'p.png', contentType: 'image/png' });
    assert.equal(rFar.status, 422);
    assert.equal(rFar.body.code, 'GEOFENCE_FAILED');
    assert.equal((await Incident.findById(inc._id)).status, 'In Progress');

    const rNoGps = await request(app)
      .post(`/api/collector/incidents/${inc._id}/complete`)
      .set('Authorization', `Bearer ${collectorToken}`)
      .field('captureSource', 'live-camera')
      .field('capturedAt', new Date().toISOString())
      .attach('photo', img, { filename: 'p.png', contentType: 'image/png' });
    assert.equal(rNoGps.status, 422);
    assert.equal(rNoGps.body.code, 'GEOFENCE_NO_GPS');

    const rLowAcc = await request(app)
      .post(`/api/collector/incidents/${inc._id}/complete`)
      .set('Authorization', `Bearer ${collectorToken}`)
      .field('captureSource', 'live-camera')
      .field('capturedAt', new Date().toISOString())
      .field('lat', '18.4386')
      .field('lng', '79.1288')
      .field('accuracy', '500')
      .attach('photo', img, { filename: 'p.png', contentType: 'image/png' });
    assert.equal(rLowAcc.status, 422);
    assert.equal(rLowAcc.body.code, 'GPS_ACCURACY_LOW');
  });

  it('2.4: completing same task twice with new clientRequestId returns 409 ALREADY_COMPLETED and leaves completedCount unchanged', async () => {
    const { collector, collectorToken, inc } = await setupInProgress();
    const img = await pngBuf();

    const r1 = await request(app)
      .post(`/api/collector/incidents/${inc._id}/complete`)
      .set('Authorization', `Bearer ${collectorToken}`)
      .field('clientRequestId', 'req-1')
      .field('captureSource', 'live-camera')
      .field('capturedAt', new Date().toISOString())
      .field('lat', '18.4386')
      .field('lng', '79.1288')
      .attach('photo', img, { filename: 'p.png', contentType: 'image/png' });
    assert.equal(r1.status, 200);

    const beforeCount = (await Collector.findOne({ user: collector._id }))?.completedCount || 0;

    const r2 = await request(app)
      .post(`/api/collector/incidents/${inc._id}/complete`)
      .set('Authorization', `Bearer ${collectorToken}`)
      .field('clientRequestId', 'req-2')
      .field('captureSource', 'live-camera')
      .field('capturedAt', new Date().toISOString())
      .field('lat', '18.4386')
      .field('lng', '79.1288')
      .attach('photo', img, { filename: 'p.png', contentType: 'image/png' });
    assert.equal(r2.status, 409);
    assert.equal(r2.body.code, 'ALREADY_COMPLETED');

    const afterCount = (await Collector.findOne({ user: collector._id }))?.completedCount || 0;
    assert.equal(afterCount, beforeCount);
  });

  it('2.5: 20 concurrent HTTP assign calls to different collectors succeed per §5.1 (Assigned->Assigned reassign allowed) and member reports stay consistent', async () => {
    const { user: citizen } = await createAndLoginUser({ role: 'citizen' });
    const { user: admin, token: adminToken } = await createAndLoginUser({ role: 'admin' });
    const collectors = await Promise.all(Array.from({ length: 20 }, () => createAndLoginUser({ role: 'collector' })));

    const rep = await WasteReport.create({
      citizen: citizen._id,
      category: 'Plastic',
      description: 'Concurrent assign HTTP',
      photo: { url: '/uploads/00000000-0000-4000-8000-000000000091.jpg', storage: 'local' },
      capture: { source: 'gallery-upload', lat: 18.4386, lng: 79.1288, verified: false },
      geo: { type: 'Point', coordinates: [79.1288, 18.4386] },
    });
    const inc = await attachReport(rep);
    await reviewIncident(inc._id, { decision: 'approve', by: admin._id });

    const responses = await Promise.all(
      collectors.map(({ user }) =>
        request(app)
          .patch(`/api/admin/incidents/${inc._id}/assign`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ collectorId: user._id }),
      ),
    );

    const wins = responses.filter((r) => r.status === 200);
    assert.equal(wins.length, 20);

    const collectorIds = new Set(collectors.map(({ user }) => String(user._id)));
    const finalInc = await Incident.findById(inc._id).lean();
    const updatedRep = await WasteReport.findById(rep._id).lean();
    assert.ok(collectorIds.has(String(finalInc.assignedCollector)));
    assert.ok(collectorIds.has(String(updatedRep.assignedCollector)));
  });

  it('2.6: illegal transitions Pending->Completed, Rejected->Approved, Completed->Assigned, Pending Verification->In Progress return 409 INVALID_TRANSITION', async () => {
    const { user: admin } = await createAndLoginUser({ role: 'admin' });
    const { user: collector } = await createAndLoginUser({ role: 'collector' });

    const incPending = await Incident.create({ category: 'Plastic', status: 'Pending', firstReportAt: new Date() });
    await assert.rejects(() => transitionIncident(incPending._id, { from: ['In Progress'], to: 'Completed', by: admin._id }), { status: 409, errorCode: 'INVALID_TRANSITION' });

    const incRejected = await Incident.create({ category: 'Plastic', status: 'Rejected', firstReportAt: new Date() });
    await assert.rejects(() => reviewIncident(incRejected._id, { decision: 'approve', by: admin._id }), { status: 409, errorCode: 'INVALID_TRANSITION' });

    const incCompleted = await Incident.create({ category: 'Plastic', status: 'Completed', firstReportAt: new Date() });
    await assert.rejects(() => assignIncident(incCompleted._id, { collectorId: collector._id, by: admin._id }), { status: 409, errorCode: 'INVALID_TRANSITION' });

    const incPV = await Incident.create({ category: 'Plastic', status: 'Pending Verification', assignedCollector: collector._id, firstReportAt: new Date() });
    await assert.rejects(() => transitionIncident(incPV._id, { from: ['Assigned', 'Accepted'], to: 'In Progress', by: collector._id }), { status: 409, errorCode: 'INVALID_TRANSITION' });
  });

  it('2.7: verify after 24h returns 409 VERIFICATION_WINDOW_CLOSED; 11th reopen in 24h returns 429 RATE_LIMITED', async () => {
    const { citizenToken, collectorToken, inc, rep } = await setupInProgress();
    const img = await pngBuf();

    await request(app)
      .post(`/api/collector/incidents/${inc._id}/complete`)
      .set('Authorization', `Bearer ${collectorToken}`)
      .field('captureSource', 'live-camera')
      .field('capturedAt', new Date().toISOString())
      .field('lat', '18.4386')
      .field('lng', '79.1288')
      .attach('photo', img, { filename: 'p.png', contentType: 'image/png' });

    await Incident.updateOne({ _id: inc._id }, { $set: { 'verification.dueAt': new Date(Date.now() - 1000) } });

    const rExpired = await request(app)
      .post(`/api/reports/${rep._id}/verify`)
      .set('Authorization', `Bearer ${citizenToken}`)
      .field('action', 'reopen')
      .field('reason', 'Too late to reopen now');
    assert.equal(rExpired.status, 409);
    assert.equal(rExpired.body.code, 'VERIFICATION_WINDOW_CLOSED');

    // Rate limit test: 11th reopen in 24h -> 429
    process.env.RATE_LIMIT_TEST = 'true';
    await Incident.updateOne({ _id: inc._id }, { $set: { 'verification.dueAt': new Date(Date.now() + 86400000) } });
    for (let i = 0; i < 10; i++) {
      await Incident.updateOne({ _id: inc._id }, { $set: { status: 'Pending Verification' } });
      await WasteReport.updateOne({ _id: rep._id }, { $set: { status: 'Pending Verification' } });
      const r = await request(app)
        .post(`/api/reports/${rep._id}/verify`)
        .set('Authorization', `Bearer ${citizenToken}`)
        .field('action', 'reopen')
        .field('reason', 'Still not cleaned properly');
      assert.equal(r.status, 200);
    }
    const r11 = await request(app)
      .post(`/api/reports/${rep._id}/verify`)
      .set('Authorization', `Bearer ${citizenToken}`)
      .field('action', 'reopen')
      .field('reason', 'Eleventh reopen attempt');
    assert.equal(r11.status, 429);
    assert.equal(r11.body.code, 'RATE_LIMITED');
  });

  it('2.8: verificationSweep twice increments Collector.completedCount only once', async () => {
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

    const future = new Date(Date.now() + 25 * 3600000);
    const s1 = await verificationSweep(future);
    const s2 = await verificationSweep(future);
    assert.equal(s1.finalized, 1);
    assert.equal(s2.finalized, 0);
    const cDoc = await Collector.findOne({ user: collector._id });
    assert.equal(cDoc.completedCount, 1);
  });

  it('2.10: queue request with lat=abc, lat=91, partial coords returns 422 with no stack trace', async () => {
    const { token } = await createAndLoginUser({ role: 'collector' });
    for (const qs of ['lat=abc&lng=79.1', 'lat=91&lng=79.1', 'lat=18.4']) {
      const res = await request(app).get(`/api/collector/queue?${qs}`).set('Authorization', `Bearer ${token}`);
      assert.ok([400, 422].includes(res.status), `Expected 400/422 for "${qs}", got ${res.status}`);
      assert.equal(res.body.stack, undefined);
    }
  });

  it('2.11: GET /api/collector/route with 12 stops (ROUTE_MAX_STOPS=12) returns >=3 Google Maps URLs <=2048 chars with <=3 waypoints + 1 dest', async () => {
    process.env.ROUTE_MAX_STOPS = '12';
    const { user: cA, token: tA } = await createAndLoginUser({ role: 'collector' });
    await Incident.insertMany(
      Array.from({ length: 12 }, (_, i) => ({
        code: `INC-12-${i}`,
        category: 'Plastic',
        status: 'Assigned',
        taskStatus: 'Assigned',
        assignedCollector: cA._id,
        priorityScore: 20 + i,
        firstReportAt: new Date(),
        geo: { type: 'Point', coordinates: [79.1288 + i * 0.002, 18.4386 + i * 0.002] },
      })),
    );

    const routeRes = await request(app).get('/api/collector/route?lat=18.4386&lng=79.1288&max=12').set('Authorization', `Bearer ${tA}`);
    assert.equal(routeRes.status, 200);
    assert.equal(routeRes.body.stops.length, 12);
    assert.ok(routeRes.body.legs.length >= 3);
    for (const leg of routeRes.body.legs) {
      assert.ok(leg.googleMapsUrl.length <= 2048);
      const u = new URL(leg.googleMapsUrl);
      const wp = u.searchParams.get('waypoints');
      const wpCount = wp ? wp.split('|').length : 0;
      assert.ok(wpCount <= 3, `Expected <=3 waypoints, got ${wpCount}`);
      assert.ok(u.searchParams.get('destination'));
    }
  });

  it('2.12: collector cannot complete another collector pickup (403/404) or Cancelled pickup (409)', async () => {
    const { user: citizen } = await createAndLoginUser({ role: 'citizen' });
    const { user: c1, token: t1 } = await createAndLoginUser({ role: 'collector' });
    const { token: t2 } = await createAndLoginUser({ role: 'collector' });

    const pCancelled = await PickupRequest.create({
      citizen: citizen._id,
      wasteType: 'Bulky',
      preferredDate: new Date(Date.now() + 86400000),
      address: '123 Main',
      status: 'Cancelled',
      assignedCollector: c1._id,
    });

    const rOther = await request(app)
      .patch(`/api/collector/pickups/${pCancelled._id}/complete`)
      .set('Authorization', `Bearer ${t2}`)
      .send({});
    assert.ok([403, 404].includes(rOther.status));

    const rCancelled = await request(app)
      .patch(`/api/collector/pickups/${pCancelled._id}/complete`)
      .set('Authorization', `Bearer ${t1}`)
      .send({});
    assert.equal(rCancelled.status, 409);
  });

  it('2.14: legacy PATCH /admin/reports/:id/assign keeps response shape { report }', async () => {
    const { user: citizen } = await createAndLoginUser({ role: 'citizen' });
    const { token: adminToken } = await createAndLoginUser({ role: 'admin' });
    const { user: collector } = await createAndLoginUser({ role: 'collector' });
    const rep = await WasteReport.create({
      citizen: citizen._id,
      category: 'Plastic',
      description: 'Legacy shape',
      status: 'Approved',
      photo: { url: '/uploads/00000000-0000-4000-8000-000000000092.jpg', storage: 'local' },
      capture: { source: 'gallery-upload', verified: false },
    });
    const res = await request(app)
      .patch(`/api/admin/reports/${rep._id}/assign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ collectorId: collector._id });
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(res.body), ['report']);
  });

  it('QA script: check-invariants exits non-zero on drifted report and exits 0 after reconcileSweep', async () => {
    const { user: citizen } = await createAndLoginUser({ role: 'citizen' });
    const inc = await Incident.create({ category: 'Plastic', status: 'Approved', firstReportAt: new Date() });
    await WasteReport.create({
      citizen: citizen._id,
      incident: inc._id,
      category: 'Plastic',
      description: 'Drifted for QA script',
      status: 'Pending',
      photo: { url: '/uploads/00000000-0000-4000-8000-000000000093.jpg', storage: 'local' },
      capture: { source: 'gallery-upload', verified: false },
    });

    await assert.rejects(
      () => execFileAsync(process.execPath, ['scripts/qa/check-invariants.js'], { cwd: process.cwd(), env: { ...process.env } }),
      (err) => err.code !== 0,
    );

    const rec = await reconcileSweep();
    assert.equal(rec.repaired, 1);

    const clean = await execFileAsync(process.execPath, ['scripts/qa/check-invariants.js'], { cwd: process.cwd(), env: { ...process.env } });
    assert.ok(clean.stdout.includes('0 violations'));
  });
});
