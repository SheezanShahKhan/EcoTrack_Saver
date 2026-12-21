import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import app from './helpers/app.js';
import { connectDb, closeDb } from './helpers/db.js';

describe('Smoke tests', () => {
  before(async () => {
    await connectDb();
  });

  after(async () => {
    await closeDb();
  });

  it('GET /api/health returns 200', async () => {
    const res = await request(app).get('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
  });

  it('unauthenticated GET /api/reports/mine returns 401', async () => {
    const res = await request(app).get('/api/reports/mine');
    assert.equal(res.status, 401);
  });
});
