import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';
import request from 'supertest';
import app from '../helpers/app.js';
import { connectDb, clearDb, closeDb } from '../helpers/db.js';
import { createAndLoginUser } from '../helpers/auth.js';
import { initSocket } from '../../services/socket.js';
import SmartBin from '../../models/SmartBin.js';
import WasteReport from '../../models/WasteReport.js';
import User from '../../models/User.js';
import Notification from '../../models/Notification.js';

const execFileAsync = promisify(execFile);
const UPLOADS_DIR = path.resolve('uploads');

function extractCookie(res, name = 'eco_rt') {
  const cookies = res.headers['set-cookie'] || [];
  const match = cookies.find((c) => c.startsWith(`${name}=`));
  if (!match) return null;
  return match.split(';')[0].slice(name.length + 1);
}

function make1BitBombPngHeader(w = 60000, h = 60000) {
  const buf = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12);
  buf.writeUInt32BE(w, 16);
  buf.writeUInt32BE(h, 20);
  buf[24] = 1; // 1-bit
  buf[25] = 0; // grayscale
  return buf;
}

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

describe('QA Phase 1 adversarial suite', () => {
  const saved = { ...process.env };
  const createdFiles = [];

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
    for (const f of createdFiles) {
      await fs.unlink(f).catch(() => {});
    }
    await closeDb();
  });

  it('1.1: Citizen B cannot read Citizen A report and receives no email/phone', async () => {
    const { user: citizenA } = await createAndLoginUser({ role: 'citizen', email: 'citA@ecotrack.local', phone: '9111111111' });
    const { token: tokenB } = await createAndLoginUser({ role: 'citizen', email: 'citB@ecotrack.local' });

    const report = await WasteReport.create({
      citizen: citizenA._id,
      category: 'Plastic',
      description: 'Private report',
      photo: { url: '/uploads/00000000-0000-4000-8000-000000000011.jpg', storage: 'local' },
      capture: { source: 'gallery-upload', verified: false },
    });

    const res = await request(app).get(`/api/reports/${report._id}`).set('Authorization', `Bearer ${tokenB}`);
    assert.ok([403, 404].includes(res.status));
    const serialized = JSON.stringify(res.body);
    assert.equal(serialized.includes('citA@ecotrack.local'), false);
    assert.equal(serialized.includes('9111111111'), false);
  });

  it('1.4: login with NoSQL operator in email returns 400/401/422 and never a token', async () => {
    await createAndLoginUser({ email: 'victim@ecotrack.local', password: 'Password@123' });
    const res = await request(app).post('/api/auth/login').send({ email: { $gt: '' }, password: 'x' });
    assert.ok([400, 401, 422].includes(res.status));
    assert.equal(res.body.token, undefined);
  });

  it('1.5: admin reports search with regex metacharacters and ReDoS payload completes < 1s safely', async () => {
    const { user: citizen } = await createAndLoginUser({ role: 'citizen' });
    const { token: adminToken } = await createAndLoginUser({ role: 'admin' });
    await WasteReport.create({
      citizen: citizen._id,
      category: 'Plastic',
      description: 'aaaaaaaaaaaaaaaaaaaaaaaaaab',
      status: 'Pending',
      photo: { url: '/uploads/00000000-0000-4000-8000-000000000012.jpg', storage: 'local' },
      capture: { source: 'gallery-upload', verified: false },
    });

    const r1 = await request(app).get('/api/admin/reports?status[$ne]=x&q=.*').set('Authorization', `Bearer ${adminToken}`);
    assert.ok([200, 400].includes(r1.status));
    if (r1.status === 200) {
      assert.equal(r1.body.reports.length, 0);
    }

    const t0 = Date.now();
    const r2 = await request(app).get('/api/admin/reports?q=(a%2B)%2B$').set('Authorization', `Bearer ${adminToken}`);
    const elapsed = Date.now() - t0;
    assert.ok([200, 400].includes(r2.status));
    assert.ok(elapsed < 1000, `ReDoS check took ${elapsed}ms`);
  });

  it('1.6: re-reviewing Approved or Rejected report returns 400 and leaves status unchanged', async () => {
    const { user: citizen } = await createAndLoginUser({ role: 'citizen' });
    const { token: adminToken } = await createAndLoginUser({ role: 'admin' });
    const approved = await WasteReport.create({
      citizen: citizen._id,
      category: 'Plastic',
      description: 'Already approved',
      status: 'Approved',
      photo: { url: '/uploads/00000000-0000-4000-8000-000000000013.jpg', storage: 'local' },
      capture: { source: 'gallery-upload', verified: false },
    });
    const r1 = await request(app).patch(`/api/admin/reports/${approved._id}/review`).set('Authorization', `Bearer ${adminToken}`).send({ decision: 'reject' });
    assert.equal(r1.status, 400);
    assert.equal((await WasteReport.findById(approved._id)).status, 'Approved');

    const rejected = await WasteReport.create({
      citizen: citizen._id,
      category: 'Plastic',
      description: 'Already rejected',
      status: 'Rejected',
      photo: { url: '/uploads/00000000-0000-4000-8000-000000000014.jpg', storage: 'local' },
      capture: { source: 'gallery-upload', verified: false },
    });
    const r2 = await request(app).patch(`/api/admin/reports/${rejected._id}/review`).set('Authorization', `Bearer ${adminToken}`).send({ decision: 'approve' });
    assert.equal(r2.status, 400);
    assert.equal((await WasteReport.findById(rejected._id)).status, 'Rejected');
  });

  it('1.7: rejects 0-byte, GIF, and SVG uploads (415 INVALID_IMAGE when image/jpeg, 400 via multer fileFilter for non-allowlisted MIME)', async () => {
    const { token } = await createAndLoginUser({ role: 'citizen' });

    const disguisedCases = [
      { buf: Buffer.alloc(0), filename: 'empty.jpg', contentType: 'image/jpeg', label: '0-byte' },
      { buf: Buffer.from('GIF89a\x01\x00\x01\x00\x80\x00\x00\xff\xff\xff\x00\x00\x00!\xf9\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;', 'binary'), filename: 'anim.gif', contentType: 'image/jpeg', label: 'GIF-as-jpeg' },
      { buf: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), filename: 'xss.svg', contentType: 'image/jpeg', label: 'SVG-as-jpeg' },
    ];

    for (const c of disguisedCases) {
      const res = await request(app)
        .post('/api/reports')
        .set('Authorization', `Bearer ${token}`)
        .field('category', 'Plastic')
        .field('description', `Bad ${c.label}`)
        .attach('photo', c.buf, { filename: c.filename, contentType: c.contentType });
      assert.equal(res.status, 415, `${c.label} expected 415, got ${res.status}`);
      assert.equal(res.body.code, 'INVALID_IMAGE');
    }

    for (const [buf, filename, contentType] of [
      [Buffer.from('GIF89a\x01\x00\x01\x00\x80\x00\x00\xff\xff\xff\x00\x00\x00!\xf9\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;', 'binary'), 'anim.gif', 'image/gif'],
      [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'x.svg', 'image/svg+xml'],
    ]) {
      const res = await request(app)
        .post('/api/reports')
        .set('Authorization', `Bearer ${token}`)
        .field('category', 'Plastic')
        .field('description', `Bad ${filename}`)
        .attach('photo', buf, { filename, contentType });
      assert.ok([400, 415].includes(res.status), `${filename} expected 400/415, got ${res.status}`);
    }
  });

  it('1.8: 60000x60000 1-bit PNG decompression bomb rejected 415 within 3s and RSS growth < 200MB', async () => {
    const { token } = await createAndLoginUser({ role: 'citizen' });
    const rssBefore = process.memoryUsage().rss;
    const t0 = Date.now();
    const res = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${token}`)
      .field('category', 'Plastic')
      .field('description', 'Bomb 60k')
      .attach('photo', make1BitBombPngHeader(), { filename: 'bomb60k.png', contentType: 'image/png' });
    const elapsed = Date.now() - t0;
    const rssDeltaMb = (process.memoryUsage().rss - rssBefore) / (1024 * 1024);

    assert.equal(res.status, 415);
    assert.ok(elapsed < 3000, `Expected <3000ms, got ${elapsed}ms`);
    assert.ok(rssDeltaMb < 200, `Expected RSS delta <200MB, got ${rssDeltaMb.toFixed(1)}MB`);
  });

  it('1.10: /uploads blocks traversal, encoded traversal, html, directory listing, and sets security headers on real image', async () => {
    for (const p of ['/uploads/../.env', '/uploads/%2e%2e/server.js', '/uploads/a.html', '/uploads/']) {
      const r = await request(app).get(p);
      assert.ok([403, 404].includes(r.status), `${p} returned ${r.status}`);
    }

    const { token } = await createAndLoginUser({ role: 'citizen' });
    const png = await sharp({ create: { width: 16, height: 16, channels: 3, background: { r: 10, g: 20, b: 30 } } }).png().toBuffer();
    const up = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${token}`)
      .field('category', 'Plastic')
      .field('description', 'Header check')
      .attach('photo', png, { filename: 'ok.png', contentType: 'image/png' });
    assert.equal(up.status, 201);
    const filename = up.body.report.photo.publicId;
    createdFiles.push(path.join(UPLOADS_DIR, filename));

    const imgRes = await request(app).get(`/uploads/${filename}`);
    assert.equal(imgRes.status, 200);
    assert.equal(imgRes.headers['x-content-type-options'], 'nosniff');
    assert.ok(imgRes.headers['content-security-policy']?.includes('sandbox'));
  });

  it('1.12: two reports 3000 km apart within 2 minutes flag impossible-travel', async () => {
    const { token } = await createAndLoginUser({ role: 'citizen' });
    const img1 = await sharp({ create: { width: 20, height: 20, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toBuffer();
    const img2 = await sharp({ create: { width: 20, height: 20, channels: 3, background: { r: 4, g: 5, b: 6 } } }).png().toBuffer();
    const t1 = new Date(Date.now() - 60_000).toISOString();
    const t2 = new Date().toISOString();

    const r1 = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${token}`)
      .field('category', 'Plastic')
      .field('description', 'Loc 1')
      .field('captureSource', 'live-camera')
      .field('capturedAt', t1)
      .field('lat', '18.4386')
      .field('lng', '79.1288')
      .attach('photo', img1, { filename: 'l1.png', contentType: 'image/png' });
    assert.equal(r1.status, 201);
    createdFiles.push(path.join(UPLOADS_DIR, r1.body.report.photo.publicId));

    const r2 = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${token}`)
      .field('category', 'Plastic')
      .field('description', 'Loc 2 ~3000km away')
      .field('captureSource', 'live-camera')
      .field('capturedAt', t2)
      .field('lat', '45.4386')
      .field('lng', '79.1288')
      .attach('photo', img2, { filename: 'l2.png', contentType: 'image/png' });
    assert.equal(r2.status, 201);
    createdFiles.push(path.join(UPLOADS_DIR, r2.body.report.photo.publicId));
    assert.ok(r2.body.report.capture.flags.includes('impossible-travel'));
  });

  it('1.13: bin ingest invalid keys return identical 401 DEVICE_KEY_INVALID body and <=30ms median latency delta over 50 calls', async () => {
    const { token: adminToken } = await createAndLoginUser({ role: 'admin' });
    const binA = await SmartBin.create({ binId: 'BIN-LAT-A', name: 'A', location: { lat: 18.4, lng: 79.1 } });
    const binB = await SmartBin.create({ binId: 'BIN-LAT-B', name: 'B', location: { lat: 18.41, lng: 79.11 } });
    const keyA = (await request(app).post(`/api/bins/${binA._id}/rotate-key`).set('Authorization', `Bearer ${adminToken}`)).body.key;
    const binRev = await SmartBin.create({ binId: 'BIN-LAT-R', name: 'R', location: { lat: 18.42, lng: 79.12 } });
    const keyRev = (await request(app).post(`/api/bins/${binRev._id}/rotate-key`).set('Authorization', `Bearer ${adminToken}`)).body.key;
    await request(app).post(`/api/bins/${binRev._id}/revoke-key`).set('Authorization', `Bearer ${adminToken}`);

    process.env.DEVICE_API_KEY = 'legacy-secret-123';
    delete process.env.LEGACY_DEVICE_KEY_ENABLED;

    const scenarios = [
      { name: 'unknown', binId: 'BIN-LAT-A', key: 'ecb_unknown_key_0000' },
      { name: 'crossBin', binId: 'BIN-LAT-B', key: keyA },
      { name: 'revoked', binId: 'BIN-LAT-R', key: keyRev },
      { name: 'legacyDisabled', binId: 'BIN-LAT-A', key: 'legacy-secret-123' },
    ];

    const bodies = [];
    const medians = [];
    for (const s of scenarios) {
      const times = [];
      for (let i = 0; i < 50; i++) {
        const t0 = performance.now();
        const r = await request(app).post('/api/bins/ingest').set('x-device-key', s.key).send({ binId: s.binId, fillPercentage: 50 });
        times.push(performance.now() - t0);
        assert.equal(r.status, 401);
        assert.equal(r.body.code, 'DEVICE_KEY_INVALID');
        if (i === 0) bodies.push(r.body);
      }
      medians.push(median(times));
    }

    for (const b of bodies) {
      assert.deepEqual(b, bodies[0]);
    }
    const spread = Math.max(...medians) - Math.min(...medians);
    assert.ok(spread <= 30, `Median latency spread ${spread.toFixed(2)}ms exceeded 30ms`);
  });

  it('1.15: oscillating 20->85->20->85->20 inside 30 min sets fault and sends at most 1 collector notification', async () => {
    const { user: collector } = await createAndLoginUser({ role: 'collector' });
    const { token: adminToken } = await createAndLoginUser({ role: 'admin' });
    const bin = await SmartBin.create({ binId: 'BIN-OSC-QA', name: 'Osc QA', location: { lat: 18.4, lng: 79.1 }, fillPercentage: 10 });
    const key = (await request(app).post(`/api/bins/${bin._id}/rotate-key`).set('Authorization', `Bearer ${adminToken}`)).body.key;

    for (const v of [20, 85, 20, 85, 20]) {
      const r = await request(app).post('/api/bins/ingest').set('x-device-key', key).send({ binId: 'BIN-OSC-QA', fillPercentage: v });
      assert.equal(r.status, 200);
    }

    const updated = await SmartBin.findById(bin._id);
    assert.equal(updated.fault.state, 'oscillating');
    const collectorAlerts = await Notification.find({ user: collector._id });
    assert.ok(collectorAlerts.length <= 1, `Expected at most 1 collector alert, got ${collectorAlerts.length}`);

    const alertsBefore = await Notification.countDocuments({ type: 'bin_alert' });
    await request(app).post('/api/bins/ingest').set('x-device-key', key).send({ binId: 'BIN-OSC-QA', fillPercentage: 85 });
    const alertsAfter = await Notification.countDocuments({ type: 'bin_alert' });
    assert.equal(alertsAfter, alertsBefore);
  });

  it('1.16: refresh token cannot be used after logout', async () => {
    const { res: loginRes } = await createAndLoginUser({ role: 'citizen' });
    const raw = extractCookie(loginRes);
    const out = await request(app).post('/api/auth/logout').set('Cookie', `eco_rt=${raw}`);
    assert.equal(out.status, 200);

    const ref = await request(app).post('/api/auth/refresh').set('Cookie', `eco_rt=${raw}`);
    assert.equal(ref.status, 401);
  });

  it('1.17: socket handshake refuses access token issued before logout-all', async () => {
    const { token } = await createAndLoginUser({ role: 'citizen' });
    const server = http.createServer(app);
    initSocket(server);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();

    try {
      const out = await request(app).post('/api/auth/logout-all').set('Authorization', `Bearer ${token}`);
      assert.equal(out.status, 200);

      // Engine.IO v4 polling handshake + Socket.IO CONNECT with old token
      const openRes = await fetch(`http://127.0.0.1:${port}/socket.io/?EIO=4&transport=polling`);
      const openText = await openRes.text();
      const sid = JSON.parse(openText.slice(1)).sid;

      await fetch(`http://127.0.0.1:${port}/socket.io/?EIO=4&transport=polling&sid=${sid}`, {
        method: 'POST',
        body: `40${JSON.stringify({ token })}`,
      });

      const pollRes = await fetch(`http://127.0.0.1:${port}/socket.io/?EIO=4&transport=polling&sid=${sid}`);
      const pollText = await pollRes.text();
      assert.ok(pollText.includes('Unauthorized') || pollText.startsWith('44'), `Expected Unauthorized/44, got ${pollText}`);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('1.19: spoofing X-Forwarded-For does not bypass IP-keyed login limiter when TRUST_PROXY=0', async () => {
    process.env.RATE_LIMIT_TEST = 'true';
    await createAndLoginUser({ email: 'xff@ecotrack.local', password: 'Password@123' });

    for (let i = 0; i < 10; i++) {
      const r = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', `10.0.0.${i + 1}`)
        .send({ email: 'xff@ecotrack.local', password: 'wrong' });
      assert.equal(r.status, 401);
    }

    const r11 = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '10.0.0.99')
      .send({ email: 'xff@ecotrack.local', password: 'wrong' });
    assert.equal(r11.status, 429);
    assert.equal(r11.body.code, 'RATE_LIMITED');
  });

  it('1.20: profile password change without/with wrong currentPassword leaves old password working', async () => {
    const { token } = await createAndLoginUser({ email: 'pwkeep@ecotrack.local', password: 'OldPassword@1' });
    const rMissing = await request(app).patch('/api/auth/profile').set('Authorization', `Bearer ${token}`).send({ password: 'NewPassword@1' });
    assert.ok([400, 401, 422].includes(rMissing.status));

    const rWrong = await request(app).patch('/api/auth/profile').set('Authorization', `Bearer ${token}`).send({ currentPassword: 'Wrong', password: 'NewPassword@1' });
    assert.ok([400, 401, 403].includes(rWrong.status));

    const loginOld = await request(app).post('/api/auth/login').send({ email: 'pwkeep@ecotrack.local', password: 'OldPassword@1' });
    assert.equal(loginOld.status, 200);
  });

  it('1.21: seed script populates empty DB, all 3 seed accounts login, BIN-001..004 exist', async () => {
    await execFileAsync(process.execPath, ['seed.js'], {
      cwd: process.cwd(),
      env: { ...process.env },
    });

    const accounts = [
      ['admin@ecotrack.local', 'Admin@12345'],
      ['collector@ecotrack.local', 'Collector@123'],
      ['citizen@ecotrack.local', 'Citizen@123'],
    ];
    for (const [email, password] of accounts) {
      const r = await request(app).post('/api/auth/login').send({ email, password });
      assert.equal(r.status, 200, `Seed login failed for ${email}`);
      assert.ok(r.body.token);
    }

    for (const binId of ['BIN-001', 'BIN-002', 'BIN-003', 'BIN-004']) {
      const b = await SmartBin.findOne({ binId });
      assert.ok(b, `Missing seeded bin ${binId}`);
    }
  });

  it('1.22: NODE_ENV=production node server.js without JWT_SECRET exits non-zero naming JWT_SECRET', async () => {
    const cleanEnv = { ...process.env, NODE_ENV: 'production', MONGO_URI: 'mongodb://127.0.0.1:27017/ecotrack', CLIENT_URL: 'http://localhost:5173' };
    delete cleanEnv.JWT_SECRET;
    try {
      await execFileAsync(process.execPath, ['server.js'], { cwd: process.cwd(), env: cleanEnv });
      assert.fail('Expected server.js to exit non-zero');
    } catch (err) {
      assert.notEqual(err.code, 0);
      assert.ok((err.stderr || err.message).includes('JWT_SECRET'), `Expected JWT_SECRET in stderr: ${err.stderr}`);
    }
  });
});
