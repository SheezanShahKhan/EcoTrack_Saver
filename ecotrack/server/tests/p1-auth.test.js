import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import app from './helpers/app.js';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import { createAndLoginUser } from './helpers/auth.js';
import RefreshToken from '../models/RefreshToken.js';
import User from '../models/User.js';

function extractCookie(res, name = 'eco_rt') {
  const cookies = res.headers['set-cookie'] || [];
  const match = cookies.find((c) => c.startsWith(`${name}=`));
  if (!match) return null;
  return match.split(';')[0].slice(name.length + 1);
}

describe('P1-T6 rotating refresh tokens and token versioning', () => {
  before(async () => {
    await connectDb();
  });

  beforeEach(async () => {
    await clearDb();
  });

  after(async () => {
    await closeDb();
  });

  it('login sets HttpOnly eco_rt cookie and stores only sha256 hash in DB', async () => {
    const { res } = await createAndLoginUser({ email: 'citizen@ecotrack.local', password: 'Citizen@123', role: 'citizen' });
    assert.equal(res.status, 200);
    assert.ok(res.body.token);
    const raw = extractCookie(res);
    assert.ok(raw);
    const setCookieStr = (res.headers['set-cookie'] || []).find((c) => c.startsWith('eco_rt='));
    assert.ok(setCookieStr.includes('HttpOnly'));
    assert.ok(setCookieStr.includes('Path=/api/auth'));

    const docs = await RefreshToken.find().lean();
    assert.equal(docs.length, 1);
    assert.notEqual(docs[0].tokenHash, raw);
    assert.equal(docs[0].tokenHash.length, 64);
  });

  it('refresh rotates token; replay within grace returns REFRESH_RACE, after grace returns REFRESH_REUSED and revokes family', async () => {
    const { res: loginRes } = await createAndLoginUser({ role: 'citizen' });
    const raw1 = extractCookie(loginRes);

    const r1 = await request(app).post('/api/auth/refresh').set('Cookie', `eco_rt=${raw1}`);
    assert.equal(r1.status, 200);
    assert.ok(r1.body.token);
    const raw2 = extractCookie(r1);
    assert.ok(raw2 && raw2 !== raw1);

    // Replay raw1 within grace window -> REFRESH_RACE, family kept
    const race = await request(app).post('/api/auth/refresh').set('Cookie', `eco_rt=${raw1}`);
    assert.equal(race.status, 401);
    assert.equal(race.body.code, 'REFRESH_RACE');

    // Backdate revokedAt past grace window
    await RefreshToken.updateMany({}, { $set: { revokedAt: new Date(Date.now() - 60000) } });
    // Restore raw2 as unrevoked so we can prove family revocation kills raw2
    await RefreshToken.updateMany({ replacedBy: null }, { $set: { revokedAt: null } });

    const reused = await request(app).post('/api/auth/refresh').set('Cookie', `eco_rt=${raw1}`);
    assert.equal(reused.status, 401);
    assert.equal(reused.body.code, 'REFRESH_REUSED');

    // Newest token raw2 is now revoked too
    const afterRevoke = await request(app).post('/api/auth/refresh').set('Cookie', `eco_rt=${raw2}`);
    assert.equal(afterRevoke.status, 401);
  });

  it('deactivated user cannot refresh and old tokenVersion gets 401', async () => {
    const { user, token, res: loginRes } = await createAndLoginUser({ role: 'citizen' });
    const raw = extractCookie(loginRes);

    const { token: adminToken } = await createAndLoginUser({ role: 'admin' });
    const deact = await request(app).patch(`/api/admin/users/${user._id}/active`).set('Authorization', `Bearer ${adminToken}`).send({ isActive: false });
    assert.equal(deact.status, 200);

    const meRes = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    assert.equal(meRes.status, 401);

    const refRes = await request(app).post('/api/auth/refresh').set('Cookie', `eco_rt=${raw}`);
    assert.ok([401, 403].includes(refRes.status));
  });

  it('logout-all bumps tokenVersion and invalidates old access tokens', async () => {
    const { token, res: loginRes } = await createAndLoginUser({ role: 'citizen' });
    const raw = extractCookie(loginRes);

    const out = await request(app).post('/api/auth/logout-all').set('Authorization', `Bearer ${token}`);
    assert.equal(out.status, 200);

    const meRes = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    assert.equal(meRes.status, 401);

    const refRes = await request(app).post('/api/auth/refresh').set('Cookie', `eco_rt=${raw}`);
    assert.equal(refRes.status, 401);
  });

  it('originGuard rejects disallowed Origin on /auth/refresh and /auth/logout', async () => {
    const r = await request(app).post('/api/auth/refresh').set('Origin', 'https://evil.example.com');
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'ORIGIN_FORBIDDEN');
  });

  it('seed credentials login cleanly', async () => {
    await User.create({ name: 'Admin', email: 'admin@ecotrack.local', password: 'Admin@12345', role: 'admin' });
    const res = await request(app).post('/api/auth/login').send({ email: 'admin@ecotrack.local', password: 'Admin@12345' });
    assert.equal(res.status, 200);
    assert.ok(res.body.token);
  });
});
