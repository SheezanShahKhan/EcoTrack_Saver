import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import app from './helpers/app.js';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import { createAndLoginUser } from './helpers/auth.js';
import Incident from '../models/Incident.js';
import SmartBin from '../models/SmartBin.js';

describe('P2-T5 collector queue, route and GPX', () => {
  before(async () => {
    await connectDb();
    await Promise.all([Incident.createIndexes(), SmartBin.createIndexes()]);
  });

  beforeEach(async () => {
    await clearDb();
  });

  after(async () => {
    await closeDb();
  });

  it('collector sees only their own assigned incidents and bins', async () => {
    const { user: cA, token: tA } = await createAndLoginUser({ role: 'collector' });
    const { user: cB } = await createAndLoginUser({ role: 'collector' });

    await Incident.create([
      {
        category: 'Plastic', status: 'Assigned', taskStatus: 'Assigned', assignedCollector: cA._id,
        priorityScore: 20, firstReportAt: new Date(), geo: { type: 'Point', coordinates: [79.1288, 18.4386] },
        address: 'A & B Street',
      },
      {
        category: 'Glass', status: 'Assigned', taskStatus: 'Assigned', assignedCollector: cB._id,
        priorityScore: 30, firstReportAt: new Date(), geo: { type: 'Point', coordinates: [79.13, 18.44] },
      },
    ]);

    const res = await request(app).get('/api/collector/queue?lat=18.4386&lng=79.1288').set('Authorization', `Bearer ${tA}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.items.length, 1);
    assert.equal(res.body.items[0].type, 'incident');
  });

  it('10 stops produce 3 chunked Google Maps URLs under 2048 chars and valid GPX XML', async () => {
    const { user: cA, token: tA } = await createAndLoginUser({ role: 'collector' });

    await Incident.insertMany(
      Array.from({ length: 10 }, (_, i) => ({
        code: `INC-RT-${i}`,
        category: 'Plastic',
        status: 'Assigned',
        taskStatus: 'Assigned',
        assignedCollector: cA._id,
        priorityScore: 20 + i,
        firstReportAt: new Date(),
        geo: { type: 'Point', coordinates: [79.1288 + i * 0.002, 18.4386 + i * 0.002] },
        address: `Stop <${i}> & Main`,
      })),
    );

    const routeRes = await request(app).get('/api/collector/route?lat=18.4386&lng=79.1288&max=10').set('Authorization', `Bearer ${tA}`);
    assert.equal(routeRes.status, 200);
    assert.equal(routeRes.body.stops.length, 10);
    assert.equal(routeRes.body.legs.length, 3);
    for (const leg of routeRes.body.legs) {
      assert.ok(leg.googleMapsUrl.length <= 2048);
      assert.ok(leg.googleMapsUrl.startsWith('https://www.google.com/maps/dir/?api=1'));
    }

    const gpxRes = await request(app).get('/api/collector/route.gpx?lat=18.4386&lng=79.1288&max=10').set('Authorization', `Bearer ${tA}`);
    assert.equal(gpxRes.status, 200);
    assert.ok(gpxRes.headers['content-type'].includes('application/gpx+xml'));
    assert.ok(gpxRes.text.startsWith('<?xml version="1.0"'));
    assert.ok(gpxRes.text.includes('<gpx version="1.1"'));
    assert.ok(gpxRes.text.includes('&lt;') && gpxRes.text.includes('&amp;'));
  });
});
