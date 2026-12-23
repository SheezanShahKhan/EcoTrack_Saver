import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import request from 'supertest';
import app from './helpers/app.js';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import { createAndLoginUser } from './helpers/auth.js';
import { clearJobs } from '../services/aiJobs.js';

async function pngBuf() {
  return sharp({ create: { width: 16, height: 16, channels: 3, background: { r: 22, g: 163, b: 74 } } }).png().toBuffer();
}

describe('P4-T3 async AI classification jobs', () => {
  const saved = { ...process.env };

  before(async () => {
    await connectDb();
  });

  beforeEach(async () => {
    await clearDb();
    clearJobs();
  });

  afterEach(() => {
    clearJobs();
    for (const k of Object.keys(process.env)) {
      if (!(k in saved)) delete process.env[k];
    }
    Object.assign(process.env, saved);
  });

  after(async () => {
    await closeDb();
  });

  it('unguessable jobId, owner-only access, failed without AI_API_KEY/demo, demo=true returns mode:demo', async () => {
    delete process.env.AI_API_KEY;
    const { token: t1 } = await createAndLoginUser({ role: 'citizen' });
    const { token: t2 } = await createAndLoginUser({ role: 'citizen' });
    const img = await pngBuf();

    // Without key and without demo=true -> fails with demoAvailable:true
    const r1 = await request(app).post('/api/ai/jobs').set('Authorization', `Bearer ${t1}`).attach('image', img, { filename: 'a.png', contentType: 'image/png' });
    assert.equal(r1.status, 202);
    assert.ok(r1.body.jobId.length >= 22);

    // User B cannot read User A's job
    const rOther = await request(app).get(`/api/ai/jobs/${r1.body.jobId}`).set('Authorization', `Bearer ${t2}`);
    assert.equal(rOther.status, 404);

    await new Promise((r) => setTimeout(r, 30));
    const rFail = await request(app).get(`/api/ai/jobs/${r1.body.jobId}`).set('Authorization', `Bearer ${t1}`);
    assert.equal(rFail.status, 200);
    assert.equal(rFail.body.status, 'failed');
    assert.equal(rFail.body.demoAvailable, true);
    assert.equal(rFail.body.result, undefined);

    // With demo=true -> done with mode: 'demo'
    const r2 = await request(app).post('/api/ai/jobs').set('Authorization', `Bearer ${t1}`).field('demo', 'true').attach('image', img, { filename: 'b.png', contentType: 'image/png' });
    assert.equal(r2.status, 202);
    await new Promise((r) => setTimeout(r, 30));
    const rDemo = await request(app).get(`/api/ai/jobs/${r2.body.jobId}`).set('Authorization', `Bearer ${t1}`);
    assert.equal(rDemo.status, 200);
    assert.equal(rDemo.body.status, 'done');
    assert.equal(rDemo.body.result.mode, 'demo');
  });

  it('returns 429 AI_QUEUE_FULL when queue exceeds AI_QUEUE_MAX', async () => {
    process.env.AI_MAX_CONCURRENCY = '0';
    process.env.AI_QUEUE_MAX = '1';
    const { token } = await createAndLoginUser({ role: 'citizen' });
    const img = await pngBuf();

    const r1 = await request(app).post('/api/ai/jobs').set('Authorization', `Bearer ${token}`).field('demo', 'true').attach('image', img, { filename: '1.png', contentType: 'image/png' });
    assert.equal(r1.status, 202);
    const r2 = await request(app).post('/api/ai/jobs').set('Authorization', `Bearer ${token}`).field('demo', 'true').attach('image', img, { filename: '2.png', contentType: 'image/png' });
    assert.equal(r2.status, 429);
    assert.equal(r2.body.code, 'AI_QUEUE_FULL');
  });
});
