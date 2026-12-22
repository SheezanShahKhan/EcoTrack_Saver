import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import app from './helpers/app.js';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import { createAndLoginUser } from './helpers/auth.js';
import PickupRequest from '../models/PickupRequest.js';

describe('P2-T8 collector pickups', () => {
  before(async () => {
    await connectDb();
  });

  beforeEach(async () => {
    await clearDb();
  });

  after(async () => {
    await closeDb();
  });

  it('collector sees only assigned pickups, completes once, second complete returns 409', async () => {
    const { user: citizen } = await createAndLoginUser({ role: 'citizen' });
    const { token: adminToken } = await createAndLoginUser({ role: 'admin' });
    const { user: c1, token: t1 } = await createAndLoginUser({ role: 'collector' });
    const { user: c2 } = await createAndLoginUser({ role: 'collector' });

    const p1 = await PickupRequest.create({
      citizen: citizen._id,
      wasteType: 'Bulky',
      preferredDate: new Date(Date.now() + 86400000),
      address: '123 Main St',
      status: 'Scheduled',
      assignedCollector: c1._id,
    });
    await PickupRequest.create({
      citizen: citizen._id,
      wasteType: 'Garden',
      preferredDate: new Date(Date.now() + 86400000),
      address: '456 Oak Ave',
      status: 'Scheduled',
      assignedCollector: c2._id,
    });

    const listRes = await request(app).get('/api/collector/pickups').set('Authorization', `Bearer ${t1}`);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.pickups.length, 1);
    assert.equal(String(listRes.body.pickups[0]._id), String(p1._id));

    const comp1 = await request(app)
      .patch(`/api/collector/pickups/${p1._id}/complete`)
      .set('Authorization', `Bearer ${t1}`)
      .send({ notes: 'Picked up cleanly' });
    assert.equal(comp1.status, 200);
    assert.equal(comp1.body.pickup.status, 'Completed');

    const comp2 = await request(app)
      .patch(`/api/collector/pickups/${p1._id}/complete`)
      .set('Authorization', `Bearer ${t1}`)
      .send({});
    assert.equal(comp2.status, 409);
    assert.equal(comp2.body.code, 'INVALID_TRANSITION');

    // Admin cannot move Completed pickup to Scheduled
    const admRes = await request(app)
      .patch(`/api/admin/pickups/${p1._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'Scheduled' });
    assert.equal(admRes.status, 400);
  });
});
