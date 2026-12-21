import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import app from './helpers/app.js';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import { createAndLoginUser } from './helpers/auth.js';
import { ROUTE_MATRIX } from './helpers/routeMatrix.js';

function extractApiRoutes(routerStack) {
  const routes = [];
  function walk(stack, prefix = '') {
    for (const layer of stack) {
      if (layer.route) {
        const p = prefix + layer.route.path;
        for (const [m, enabled] of Object.entries(layer.route.methods)) {
          if (enabled) routes.push(`${m.toUpperCase()} ${p}`);
        }
      } else if (layer.name === 'router' && layer.handle?.stack) {
        const raw = layer.regexp?.source || '';
        const match = raw.match(/^\^\\(\/[a-zA-Z0-9_-]+)/);
        const sub = match ? match[1] : '';
        walk(layer.handle.stack, prefix + sub);
      }
    }
  }
  walk(routerStack);
  return routes
    .filter((r) => r.includes('/api/'))
    .map((r) => r.replace(' /api', ' '))
    .sort();
}

describe('P1-T12 RBAC deny-matrix', () => {
  const tokens = {};

  before(async () => {
    await connectDb();
    await clearDb();
    tokens.anonymous = null;
    tokens.citizen = (await createAndLoginUser({ role: 'citizen' })).token;
    tokens.collector = (await createAndLoginUser({ role: 'collector' })).token;
    tokens.admin = (await createAndLoginUser({ role: 'admin' })).token;
  });

  after(async () => {
    await closeDb();
  });

  it('covers 100% of registered /api routes in ROUTE_MATRIX', () => {
    const registered = new Set(extractApiRoutes(app._router.stack));
    const matrix = new Set(ROUTE_MATRIX.map((r) => `${r.method} ${r.path}`));

    const missingFromMatrix = [...registered].filter((r) => !matrix.has(r));
    const extraInMatrix = [...matrix].filter((r) => !registered.has(r));

    assert.deepEqual(missingFromMatrix, [], `Routes missing from ROUTE_MATRIX: ${missingFromMatrix.join(', ')}`);
    assert.deepEqual(extraInMatrix, [], `Routes in ROUTE_MATRIX not registered: ${extraInMatrix.join(', ')}`);
  });

  it('enforces RBAC policy for anonymous, citizen, collector, and admin on every route', async () => {
    const roles = ['anonymous', 'citizen', 'collector', 'admin'];
    for (const row of ROUTE_MATRIX) {
      const url = `/api${row.path.replace(':id', '000000000000000000000001')}`;
      for (const role of roles) {
        const req = request(app)[row.method.toLowerCase()](url);
        if (row.path === '/auth/logout-all' && tokens[role]) {
          const { token } = await createAndLoginUser({ role });
          req.set('Authorization', `Bearer ${token}`);
        } else if (tokens[role]) {
          req.set('Authorization', `Bearer ${tokens[role]}`);
        }
        if (['POST', 'PATCH', 'PUT'].includes(row.method)) req.send({});

        const res = await req;
        let allowed = false;
        if (row.policy === 'P') allowed = true;
        else if (row.policy === 'D') allowed = false;
        else if (row.policy === 'A') allowed = role !== 'anonymous';
        else if (Array.isArray(row.policy)) allowed = row.policy.includes(role);

        if (row.path === '/auth/refresh') {
          assert.equal(res.status, 401);
          assert.equal(res.body.code, 'REFRESH_INVALID');
          continue;
        }
        if (allowed) {
          assert.notEqual(res.status, 401, `${role} should not get 401 on ${row.method} ${row.path}`);
          assert.notEqual(res.status, 403, `${role} should not get 403 on ${row.method} ${row.path}`);
        } else {
          const expected = role === 'anonymous' || row.policy === 'D' ? 401 : 403;
          assert.equal(res.status, expected, `${role} expected ${expected} on ${row.method} ${row.path}, got ${res.status}`);
        }
      }
    }
  });
});
