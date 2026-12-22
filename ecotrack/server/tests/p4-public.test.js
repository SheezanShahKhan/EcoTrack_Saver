import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import app from './helpers/app.js';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import Incident from '../models/Incident.js';

function scanKeys(obj, pattern) {
  if (!obj || typeof obj !== 'object') return [];
  const hits = [];
  for (const [k, v] of Object.entries(obj)) {
    if (pattern.test(k)) hits.push(k);
    if (v && typeof v === 'object') hits.push(...scanKeys(v, pattern));
  }
  return hits;
}

describe('P4-T1 public SLA dashboard', () => {
  const saved = { ...process.env };

  before(async () => {
    await connectDb();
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

  it('works unauthenticated, returns no PII keys, and suppresses areas below PUBLIC_MIN_GROUP_SIZE', async () => {
    const now = new Date();
    await Incident.insertMany(
      Array.from({ length: 3 }, (_, i) => ({
        code: `INC-PUB-${i}`,
        category: 'Plastic',
        area: 'TinyWard',
        status: 'Completed',
        firstReportAt: now,
        sla: { startAt: new Date(now.getTime() - 3600000), dueAt: new Date(now.getTime() + 3600000), resolvedAt: now },
      })),
    );

    const res = await request(app).get('/api/public/sla');
    assert.equal(res.status, 200);
    assert.ok(res.headers['cache-control'].includes('public'));
    assert.deepEqual(scanKeys(res.body, /email|phone|citizen|photo|user/i), []);
    assert.equal(res.body.byArea.some((a) => a.name === 'TinyWard'), false);
    assert.ok(res.body.suppressed >= 1);
  });

  it('enforces publicRead rate limit (61st request returns 429)', async () => {
    process.env.RATE_LIMIT_TEST = 'true';
    for (let i = 0; i < 60; i++) {
      const r = await request(app).get('/api/public/sla');
      assert.equal(r.status, 200);
    }
    const r61 = await request(app).get('/api/public/sla');
    assert.equal(r61.status, 429);
    assert.equal(r61.body.code, 'RATE_LIMITED');
  });
});
