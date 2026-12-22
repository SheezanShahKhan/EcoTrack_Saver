import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import app from './helpers/app.js';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import { createAndLoginUser } from './helpers/auth.js';
import WasteReport from '../models/WasteReport.js';
import Incident from '../models/Incident.js';
import SmartBin from '../models/SmartBin.js';

describe('P3-T4 viewport map endpoints', () => {
  before(async () => {
    await connectDb();
    await Promise.all([WasteReport.createIndexes(), Incident.createIndexes(), SmartBin.createIndexes()]);
  });

  beforeEach(async () => {
    await clearDb();
  });

  after(async () => {
    await closeDb();
  });

  it('rejects invalid bboxes (e<=w equal, s>=n, NaN, over-wide span) with 422', async () => {
    const { token: adminToken } = await createAndLoginUser({ role: 'admin' });

    for (const bad of ['79,18,79,19', '79,19,80,18', '79,abc,80,19', '0,0,25,10']) {
      const r = await request(app).get(`/api/map/reports?bbox=${bad}`).set('Authorization', `Bearer ${adminToken}`);
      assert.equal(r.status, 422, `expected 422 for bbox=${bad}`);
    }
    const wide = await request(app).get('/api/map/reports?bbox=0,0,25,10').set('Authorization', `Bearer ${adminToken}`);
    assert.equal(wide.body.code, 'VIEWPORT_TOO_LARGE');
  });

  it('handles antimeridian crossing bbox (w > e)', async () => {
    const { user: citizen } = await createAndLoginUser({ role: 'citizen' });
    const { token: adminToken } = await createAndLoginUser({ role: 'admin' });

    await WasteReport.create([
      {
        complaintId: 'ECO-AM-1', citizen: citizen._id, category: 'Plastic', description: 'East of 175',
        photo: { url: '/uploads/00000000-0000-4000-8000-000000000081.jpg', storage: 'local' },
        capture: { source: 'gallery-upload', lat: 10, lng: 178, verified: false },
        geo: { type: 'Point', coordinates: [178, 10] },
      },
      {
        complaintId: 'ECO-AM-2', citizen: citizen._id, category: 'Plastic', description: 'West of -175',
        photo: { url: '/uploads/00000000-0000-4000-8000-000000000082.jpg', storage: 'local' },
        capture: { source: 'gallery-upload', lat: 10, lng: -178, verified: false },
        geo: { type: 'Point', coordinates: [-178, 10] },
      },
      {
        complaintId: 'ECO-AM-OUT', citizen: citizen._id, category: 'Plastic', description: 'Outside',
        photo: { url: '/uploads/00000000-0000-4000-8000-000000000083.jpg', storage: 'local' },
        capture: { source: 'gallery-upload', lat: 10, lng: 50, verified: false },
        geo: { type: 'Point', coordinates: [50, 10] },
      },
    ]);

    const res = await request(app).get('/api/map/reports?bbox=175,5,-175,15').set('Authorization', `Bearer ${adminToken}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.items.length, 2);
  });

  it('sets truncated=false at exact limit and truncated=true at limit+1', async () => {
    const { user: citizen } = await createAndLoginUser({ role: 'citizen' });
    const { token: adminToken } = await createAndLoginUser({ role: 'admin' });

    await WasteReport.insertMany(
      Array.from({ length: 3 }, (_, i) => ({
        complaintId: `ECO-TR-${i}`, citizen: citizen._id, category: 'Plastic', description: `T ${i}`,
        photo: { url: '/uploads/00000000-0000-4000-8000-000000000084.jpg', storage: 'local' },
        capture: { source: 'gallery-upload', lat: 18.4, lng: 79.1, verified: false },
        geo: { type: 'Point', coordinates: [79.1, 18.4] },
      })),
    );

    const exact = await request(app).get('/api/map/reports?bbox=79,18,80,19&limit=3').set('Authorization', `Bearer ${adminToken}`);
    assert.equal(exact.status, 200);
    assert.equal(exact.body.items.length, 3);
    assert.equal(exact.body.truncated, false);

    const over = await request(app).get('/api/map/reports?bbox=79,18,80,19&limit=2').set('Authorization', `Bearer ${adminToken}`);
    assert.equal(over.status, 200);
    assert.equal(over.body.items.length, 2);
    assert.equal(over.body.truncated, true);
    assert.ok(over.body.nextCursor);
  });
});
