import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import app from './helpers/app.js';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import { createAndLoginUser } from './helpers/auth.js';
import WasteReport from '../models/WasteReport.js';
import { encodeCursor } from '../utils/pagination.js';

describe('P3-T3 cursor pagination', () => {
  before(async () => {
    await connectDb();
  });

  beforeEach(async () => {
    await clearDb();
  });

  after(async () => {
    await closeDb();
  });

  it('pages 125 reports (20 sharing same createdAt) with no duplicates or gaps', async () => {
    const { user: citizen } = await createAndLoginUser({ role: 'citizen' });
    const { token: adminToken } = await createAndLoginUser({ role: 'admin' });
    const sharedDate = new Date('2026-12-01T12:00:00.000Z');
    const docs = Array.from({ length: 125 }, (_, i) => ({
      complaintId: `ECO-PG-${i}`,
      citizen: citizen._id,
      category: 'Plastic',
      description: `Page ${i}`,
      photo: { url: '/uploads/00000000-0000-4000-8000-000000000080.jpg', storage: 'local' },
      capture: { source: 'gallery-upload', verified: false },
      createdAt: i < 20 ? sharedDate : new Date(sharedDate.getTime() + i * 1000),
      updatedAt: sharedDate,
    }));
    await WasteReport.insertMany(docs);

    const seen = [];
    let cursor = null;
    for (let page = 0; page < 5; page++) {
      const qs = cursor ? `?limit=50&cursor=${encodeURIComponent(cursor)}` : '?limit=50';
      const res = await request(app).get(`/api/admin/reports${qs}`).set('Authorization', `Bearer ${adminToken}`);
      assert.equal(res.status, 200);
      seen.push(...res.body.reports.map((r) => r._id));
      cursor = res.body.nextCursor;
      if (!cursor) break;
    }

    assert.equal(seen.length, 125);
    assert.equal(new Set(seen).size, 125);
    assert.equal(cursor, null);
  });

  it('rejects limit=0, -1, 501 with 422 and foreign/invalid cursor with 400 CURSOR_INVALID', async () => {
    const { token: adminToken } = await createAndLoginUser({ role: 'admin' });

    for (const badLimit of [0, -1, 501]) {
      const r = await request(app).get(`/api/admin/reports?limit=${badLimit}`).set('Authorization', `Bearer ${adminToken}`);
      assert.equal(r.status, 422);
    }

    const foreign = encodeCursor({ createdAt: new Date(), _id: '000000000000000000000001' }, 'map:reports');
    const rCur = await request(app).get(`/api/admin/reports?cursor=${encodeURIComponent(foreign)}`).set('Authorization', `Bearer ${adminToken}`);
    assert.equal(rCur.status, 400);
    assert.equal(rCur.body.code, 'CURSOR_INVALID');
  });
});
