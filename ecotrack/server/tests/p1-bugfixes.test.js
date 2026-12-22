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
import WasteReport from '../models/WasteReport.js';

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
    process.env.LEGACY_DEVICE_KEY_ENABLED = 'true';
    await SmartBin.create({ binId: 'BIN-T4', name: 'Test Bin', location: { lat: 18.4, lng: 79.1 }, fillPercentage: 50 });

    const okRes = await request(app).post('/api/bins/ingest').set('x-device-key', 'legacy-test-key').send({ binId: 'BIN-T4', fillPercentage: 0 });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.body.bin.fillPercentage, 0);

    for (const bad of [null, '', [], false, true, {}]) {
      const res = await request(app).post('/api/bins/ingest').set('x-device-key', 'legacy-test-key').send({ binId: 'BIN-T4', fillPercentage: bad });
      assert.equal(res.status, 422, `expected 422 for ${JSON.stringify(bad)}`);
    }
  });

  it('d: NoSQL operator injection in admin/reports and admin/users query params is neutralized', async () => {
    const { user: citizen } = await createAndLoginUser({ role: 'citizen' });
    const { token: adminToken } = await createAndLoginUser({ role: 'admin' });
    await WasteReport.create({
      citizen: citizen._id, category: 'Plastic', description: 'Bottle pile',
      photo: { url: '/uploads/00000000-0000-4000-8000-000000000001.jpg', storage: 'local' },
      capture: { source: 'gallery-upload', verified: false },
    });

    const res1 = await request(app).get('/api/admin/reports?status[$ne]=Rejected').set('Authorization', `Bearer ${adminToken}`);
    assert.equal(res1.status, 200);
    assert.equal(res1.body.reports.length, 1);

    const res2 = await request(app).get('/api/admin/users?role[$ne]=admin').set('Authorization', `Bearer ${adminToken}`);
    assert.equal(res2.status, 200);
    assert.ok(res2.body.users.some((u) => u.role === 'admin'));
  });

  it('e: reviewReport only allows Pending/Under Review and Rejected is terminal', async () => {
    const { user: citizen } = await createAndLoginUser({ role: 'citizen' });
    const { token: adminToken } = await createAndLoginUser({ role: 'admin' });
    const report = await WasteReport.create({
      citizen: citizen._id, category: 'Plastic', description: 'Bottle pile', status: 'Approved',
      photo: { url: '/uploads/00000000-0000-4000-8000-000000000002.jpg', storage: 'local' },
      capture: { source: 'gallery-upload', verified: false },
    });

    const r1 = await request(app).patch(`/api/admin/reports/${report._id}/review`).set('Authorization', `Bearer ${adminToken}`).send({ decision: 'approve' });
    assert.equal(r1.status, 400);
    assert.equal(r1.body.code, 'INVALID_TRANSITION');

    const rejected = await WasteReport.create({
      citizen: citizen._id, category: 'Plastic', description: 'Rejected pile', status: 'Rejected',
      photo: { url: '/uploads/00000000-0000-4000-8000-000000000003.jpg', storage: 'local' },
      capture: { source: 'gallery-upload', verified: false },
    });
    const r2 = await request(app).patch(`/api/admin/reports/${rejected._id}/review`).set('Authorization', `Bearer ${adminToken}`).send({ decision: 'approve' });
    assert.equal(r2.status, 400);
  });

  it('f: collector GET /reports/:id does not receive citizen email', async () => {
    const { user: citizen } = await createAndLoginUser({ role: 'citizen', email: 'secret-citizen@ecotrack.local' });
    const { user: collector, token: collectorToken } = await createAndLoginUser({ role: 'collector' });
    const report = await WasteReport.create({
      citizen: citizen._id, assignedCollector: collector._id, status: 'Assigned', taskStatus: 'Assigned',
      category: 'Plastic', description: 'PII check',
      photo: { url: '/uploads/00000000-0000-4000-8000-000000000004.jpg', storage: 'local' },
      capture: { source: 'gallery-upload', verified: false },
    });

    const res = await request(app).get(`/api/reports/${report._id}`).set('Authorization', `Bearer ${collectorToken}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.report.citizen.email, undefined);
    assert.equal(res.body.report.citizen.password, undefined);
  });

  it('g: list endpoints cap results at 200', async () => {
    const { user: citizen, token: citizenToken } = await createAndLoginUser({ role: 'citizen' });
    const docs = Array.from({ length: 205 }, (_, i) => ({
      complaintId: `ECO-CAP-${i}`,
      citizen: citizen._id, category: 'Plastic', description: `Report ${i}`,
      photo: { url: '/uploads/00000000-0000-4000-8000-000000000005.jpg', storage: 'local' },
      capture: { source: 'gallery-upload', verified: false },
    }));
    await WasteReport.insertMany(docs);

    const res = await request(app).get('/api/reports/mine?limit=200').set('Authorization', `Bearer ${citizenToken}`);
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.reports));
    assert.equal(res.body.reports.length, 200);
  });

  it('h: profile password change requires valid currentPassword', async () => {
    const { token } = await createAndLoginUser({ role: 'citizen', password: 'OldPassword@1' });

    const rMissing = await request(app).patch('/api/auth/profile').set('Authorization', `Bearer ${token}`).send({ password: 'NewPassword@1' });
    assert.equal(rMissing.status, 422);

    const rWrong = await request(app).patch('/api/auth/profile').set('Authorization', `Bearer ${token}`).send({ currentPassword: 'WrongPassword', password: 'NewPassword@1' });
    assert.equal(rWrong.status, 403);

    const rOk = await request(app).patch('/api/auth/profile').set('Authorization', `Bearer ${token}`).send({ currentPassword: 'OldPassword@1', password: 'NewPassword@1' });
    assert.equal(rOk.status, 200);
  });
});
