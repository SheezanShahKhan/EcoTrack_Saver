import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import app from './helpers/app.js';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import { createAndLoginUser } from './helpers/auth.js';
import Incident from '../models/Incident.js';
import WasteReport from '../models/WasteReport.js';
import { attachReport } from '../services/incidentService.js';

describe('P2-T4 admin incident endpoints and legacy delegation', () => {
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

  it('legacy PATCH /admin/reports/:id/assign delegates to incident and updates both', async () => {
    const { user: citizen } = await createAndLoginUser({ role: 'citizen' });
    const { token: adminToken } = await createAndLoginUser({ role: 'admin' });
    const { user: collector } = await createAndLoginUser({ role: 'collector' });

    const rep = await WasteReport.create({
      citizen: citizen._id,
      category: 'Plastic',
      description: 'Legacy assign delegation',
      photo: { url: '/uploads/00000000-0000-4000-8000-000000000030.jpg', storage: 'local' },
      capture: { source: 'gallery-upload', lat: 18.4386, lng: 79.1288, verified: false },
      geo: { type: 'Point', coordinates: [79.1288, 18.4386] },
    });
    const inc = await attachReport(rep);

    const revRes = await request(app)
      .patch(`/api/admin/reports/${rep._id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'approve' });
    assert.equal(revRes.status, 200);
    assert.equal(revRes.body.report.status, 'Approved');

    const assignRes = await request(app)
      .patch(`/api/admin/reports/${rep._id}/assign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ collectorId: collector._id });
    assert.equal(assignRes.status, 200);
    assert.equal(assignRes.body.report.status, 'Assigned');
    assert.equal(String(assignRes.body.report.assignedCollector), String(collector._id));

    const updatedInc = await Incident.findById(inc._id);
    assert.equal(updatedInc.status, 'Assigned');
    assert.equal(String(updatedInc.assignedCollector), String(collector._id));
  });

  it('GET /admin/incidents, GET /admin/incidents/:id, review, assign, and analytics totals work', async () => {
    const { user: citizen } = await createAndLoginUser({ role: 'citizen' });
    const { token: adminToken } = await createAndLoginUser({ role: 'admin' });
    const { user: collector } = await createAndLoginUser({ role: 'collector' });

    const rep = await WasteReport.create({
      citizen: citizen._id,
      category: 'Organic',
      description: 'Incident route test',
      photo: { url: '/uploads/00000000-0000-4000-8000-000000000031.jpg', storage: 'local' },
      capture: { source: 'gallery-upload', lat: 18.44, lng: 79.13, verified: false },
      geo: { type: 'Point', coordinates: [79.13, 18.44] },
    });
    const inc = await attachReport(rep);

    const listRes = await request(app).get('/api/admin/incidents?status=Pending').set('Authorization', `Bearer ${adminToken}`);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.incidents.length, 1);
    assert.equal(listRes.body.incidents[0].reporters, undefined);
    assert.ok(listRes.body.incidents[0].sla.state);
    assert.equal(listRes.body.nextCursor, null);

    const detailRes = await request(app).get(`/api/admin/incidents/${inc._id}`).set('Authorization', `Bearer ${adminToken}`);
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.body.reports.length, 1);

    const revRes = await request(app)
      .patch(`/api/admin/incidents/${inc._id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'approve', priority: 'High' });
    assert.equal(revRes.status, 200);
    assert.equal(revRes.body.incident.status, 'Approved');
    assert.equal(revRes.body.incident.priority, 'High');

    const assignRes = await request(app)
      .patch(`/api/admin/incidents/${inc._id}/assign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ collectorId: collector._id });
    assert.equal(assignRes.status, 200);
    assert.equal(assignRes.body.incident.status, 'Assigned');

    const analyticsRes = await request(app).get('/api/admin/analytics').set('Authorization', `Bearer ${adminToken}`);
    assert.equal(analyticsRes.status, 200);
    assert.equal(typeof analyticsRes.body.totals.pendingVerification, 'number');
    assert.equal(typeof analyticsRes.body.totals.reopened, 'number');
  });
});
