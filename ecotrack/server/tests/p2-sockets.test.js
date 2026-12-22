import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { io as ioClient } from '../../client/node_modules/socket.io-client/build/esm/index.js';
import app from './helpers/app.js';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import { createAndLoginUser } from './helpers/auth.js';
import { initSocket } from '../services/socket.js';
import Incident from '../models/Incident.js';
import { assignIncident } from '../services/workflow.js';

describe('P2-T9 incident socket events', () => {
  let server;
  let baseUrl;

  before(async () => {
    await connectDb();
    server = http.createServer(app);
    initSocket(server);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  beforeEach(async () => {
    await clearDb();
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await closeDb();
  });

  it('refuses unauthenticated handshake', async () => {
    await assert.rejects(
      () => new Promise((resolve, reject) => {
        const s = ioClient(baseUrl, { auth: {}, reconnection: false });
        s.on('connect', () => { s.close(); resolve('connected'); });
        s.on('connect_error', (err) => { s.close(); reject(err); });
      }),
      /Unauthorized/,
    );
  });

  it('delivers queue:update and incident:update to collector A and never to collector B', async () => {
    const { user: admin } = await createAndLoginUser({ role: 'admin' });
    const { user: cA, token: tA } = await createAndLoginUser({ role: 'collector' });
    const { token: tB } = await createAndLoginUser({ role: 'collector' });

    const sA = ioClient(baseUrl, { auth: { token: tA }, reconnection: false });
    const sB = ioClient(baseUrl, { auth: { token: tB }, reconnection: false });

    await Promise.all([
      new Promise((r) => sA.on('connect', r)),
      new Promise((r) => sB.on('connect', r)),
    ]);

    const eventsA = [];
    const eventsB = [];
    sA.on('queue:update', (p) => eventsA.push({ type: 'queue:update', p }));
    sA.on('incident:update', (p) => eventsA.push({ type: 'incident:update', p }));
    sB.on('queue:update', (p) => eventsB.push({ type: 'queue:update', p }));
    sB.on('incident:update', (p) => eventsB.push({ type: 'incident:update', p }));

    const inc = await Incident.create({
      category: 'Plastic',
      status: 'Approved',
      firstReportAt: new Date(),
    });

    await assignIncident(inc._id, { collectorId: cA._id, by: admin._id });
    await new Promise((r) => setTimeout(r, 150));

    sA.close();
    sB.close();

    assert.ok(eventsA.some((e) => e.type === 'queue:update' && e.p.reason === 'assigned'));
    assert.ok(eventsA.some((e) => e.type === 'incident:update' && e.p.status === 'Assigned'));
    assert.equal(eventsB.length, 0);
  });
});
