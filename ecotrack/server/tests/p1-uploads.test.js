import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import request from 'supertest';
import app from './helpers/app.js';
import { connectDb, clearDb, closeDb } from './helpers/db.js';
import { createAndLoginUser } from './helpers/auth.js';

const UPLOADS_DIR = path.resolve('uploads');

async function makePngBuffer(w = 32, h = 32) {
  return sharp({ create: { width: w, height: h, channels: 3, background: { r: 22, g: 163, b: 74 } } })
    .png()
    .toBuffer();
}

async function makeJpegWithExif() {
  return sharp({ create: { width: 32, height: 32, channels: 3, background: { r: 50, g: 100, b: 150 } } })
    .jpeg()
    .withMetadata({ exif: { IFD0: { ImageDescription: 'GPS-SECRET-EXIF' } } })
    .toBuffer();
}

function makeOversizedPngHeader() {
  // Valid PNG signature + IHDR claiming 100000x100000 px (10e9 > 40e6 limitInputPixels)
  const buf = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12);
  buf.writeUInt32BE(100000, 16);
  buf.writeUInt32BE(100000, 20);
  buf[24] = 8; // bit depth
  buf[25] = 2; // color type RGB
  return buf;
}

describe('P1-T8 imageGuard, safe uploads, capture flags', () => {
  const createdFiles = [];

  before(async () => {
    await connectDb();
  });

  beforeEach(async () => {
    await clearDb();
  });

  after(async () => {
    for (const f of createdFiles) {
      await fs.unlink(f).catch(() => {});
    }
    await closeDb();
  });

  it('re-encodes PNG renamed to .jpg as opaque JPEG and strips EXIF', async () => {
    const { token } = await createAndLoginUser({ role: 'citizen' });
    const png = await makePngBuffer();

    const res = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${token}`)
      .field('category', 'Plastic')
      .field('description', 'PNG renamed to jpg')
      .field('captureSource', 'gallery-upload')
      .attach('photo', png, { filename: 'fake.jpg', contentType: 'image/jpeg' });

    assert.equal(res.status, 201);
    const report = res.body.report;
    assert.equal(report.photo.mime, 'image/jpeg');
    assert.ok(report.photo.publicId.endsWith('.jpg'));
    assert.ok(report.capture.flags.includes('gallery-source'));

    const storedPath = path.join(UPLOADS_DIR, report.photo.publicId);
    createdFiles.push(storedPath);
    const storedBuf = await fs.readFile(storedPath);
    const meta = await sharp(storedBuf).metadata();
    assert.equal(meta.format, 'jpeg');
    assert.equal(meta.exif, undefined);
  });

  it('strips EXIF metadata and appended <script> polyglot payload from JPEG', async () => {
    const { token } = await createAndLoginUser({ role: 'citizen' });
    const jpgExif = await makeJpegWithExif();
    const polyglot = Buffer.concat([jpgExif, Buffer.from('<script>alert(1)</script>')]);

    const res = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${token}`)
      .field('category', 'Plastic')
      .field('description', 'Polyglot JPEG')
      .field('captureSource', 'live-camera')
      .field('capturedAt', new Date().toISOString())
      .field('lat', '18.4386')
      .field('lng', '79.1288')
      .attach('photo', polyglot, { filename: 'poly.jpg', contentType: 'image/jpeg' });

    assert.equal(res.status, 201);
    const storedPath = path.join(UPLOADS_DIR, res.body.report.photo.publicId);
    createdFiles.push(storedPath);
    const storedBuf = await fs.readFile(storedPath);
    assert.equal(storedBuf.includes('<script>'), false);
    const meta = await sharp(storedBuf).metadata();
    assert.equal(meta.exif, undefined);
  });

  it('rejects HTML disguised as image/jpeg and 100000x100000 image with 415 INVALID_IMAGE', async () => {
    const { token } = await createAndLoginUser({ role: 'citizen' });

    const htmlRes = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${token}`)
      .field('category', 'Plastic')
      .field('description', 'HTML payload')
      .attach('photo', Buffer.from('<html><script>alert(1)</script></html>'), { filename: 'bad.jpg', contentType: 'image/jpeg' });
    assert.equal(htmlRes.status, 415);
    assert.equal(htmlRes.body.code, 'INVALID_IMAGE');

    const bombRes = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${token}`)
      .field('category', 'Plastic')
      .field('description', 'Pixel bomb')
      .attach('photo', makeOversizedPngHeader(), { filename: 'bomb.png', contentType: 'image/png' });
    assert.equal(bombRes.status, 415);
    assert.equal(bombRes.body.code, 'INVALID_IMAGE');
  });

  it('flags duplicate-image for same user and duplicate-image-other-user for another user', async () => {
    const prevMode = process.env.CAPTURE_TOKEN_MODE;
    process.env.CAPTURE_TOKEN_MODE = 'report-only';
    try {
      const { token: t1 } = await createAndLoginUser({ role: 'citizen' });
      const { token: t2 } = await createAndLoginUser({ role: 'citizen' });
      const img = await makePngBuffer(40, 40);

      const r1 = await request(app)
        .post('/api/reports')
        .set('Authorization', `Bearer ${t1}`)
        .field('category', 'Plastic')
        .field('description', 'First')
        .field('captureSource', 'live-camera')
        .field('capturedAt', new Date().toISOString())
        .field('lat', '18.4386')
        .field('lng', '79.1288')
        .attach('photo', img, { filename: 'a.png', contentType: 'image/png' });
      assert.equal(r1.status, 201);
      createdFiles.push(path.join(UPLOADS_DIR, r1.body.report.photo.publicId));
      assert.equal(r1.body.report.capture.verified, true);

      const r2 = await request(app)
        .post('/api/reports')
        .set('Authorization', `Bearer ${t1}`)
        .field('category', 'Plastic')
        .field('description', 'Dup same user')
        .field('captureSource', 'live-camera')
        .field('capturedAt', new Date().toISOString())
        .field('lat', '18.4386')
        .field('lng', '79.1288')
        .attach('photo', img, { filename: 'b.png', contentType: 'image/png' });
      assert.equal(r2.status, 201);
      createdFiles.push(path.join(UPLOADS_DIR, r2.body.report.photo.publicId));
      assert.ok(r2.body.report.capture.flags.includes('duplicate-image'));
      assert.equal(r2.body.report.capture.verified, false);

      const r3 = await request(app)
        .post('/api/reports')
        .set('Authorization', `Bearer ${t2}`)
        .field('category', 'Plastic')
        .field('description', 'Dup other user')
        .field('captureSource', 'live-camera')
        .field('capturedAt', new Date().toISOString())
        .field('lat', '18.4386')
        .field('lng', '79.1288')
        .attach('photo', img, { filename: 'c.png', contentType: 'image/png' });
      assert.equal(r3.status, 201);
      createdFiles.push(path.join(UPLOADS_DIR, r3.body.report.photo.publicId));
      assert.ok(r3.body.report.capture.flags.includes('duplicate-image-other-user'));
      assert.equal(r3.body.report.capture.verified, false);
    } finally {
      if (prevMode === undefined) delete process.env.CAPTURE_TOKEN_MODE;
      else process.env.CAPTURE_TOKEN_MODE = prevMode;
    }
  });

  it('blocks traversal and non-UUID files under /uploads with 404', async () => {
    const r1 = await request(app).get('/uploads/../.env');
    assert.equal(r1.status, 404);
    const r2 = await request(app).get('/uploads/x.html');
    assert.equal(r2.status, 404);
  });
});
