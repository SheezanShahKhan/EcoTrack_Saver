import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { env, assertEnv } from '../config/env.js';

describe('env module and assertEnv', () => {
  const saved = { ...process.env };

  afterEach(() => {
    for (const k of Object.keys(process.env)) {
      if (!(k in saved)) delete process.env[k];
    }
    Object.assign(process.env, saved);
  });

  it('parses typed defaults lazily', () => {
    delete process.env.PORT;
    assert.equal(env.PORT, 5000);
    process.env.PORT = '6000';
    assert.equal(env.PORT, 6000);
  });

  it('throws in production when JWT_SECRET is missing', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.JWT_SECRET;
    process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/ecotrack';
    process.env.CLIENT_URL = 'http://localhost:5173';
    assert.throws(() => assertEnv(), /JWT_SECRET/);
  });

  it('throws in production when JWT_SECRET is short or placeholder', () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'short';
    process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/ecotrack';
    process.env.CLIENT_URL = 'http://localhost:5173';
    assert.throws(() => assertEnv(), /JWT_SECRET/);

    process.env.JWT_SECRET = 'replace-with-a-long-random-string-min-32-chars';
    assert.throws(() => assertEnv(), /JWT_SECRET/);
  });

  it('throws in production when MONGO_URI or CLIENT_URL is missing', () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'a'.repeat(40);
    delete process.env.MONGO_URI;
    delete process.env.CLIENT_URL;
    assert.throws(() => assertEnv(), /MONGO_URI/);
  });

  it('warns and does not throw in development when JWT_SECRET is missing', () => {
    process.env.NODE_ENV = 'development';
    delete process.env.JWT_SECRET;
    const warnings = [];
    const origWarn = console.warn;
    console.warn = (msg) => warnings.push(msg);
    try {
      assert.doesNotThrow(() => assertEnv());
      assert.ok(warnings.some((w) => w.includes('JWT_SECRET')));
    } finally {
      console.warn = origWarn;
    }
  });

  it('rejects COOKIE_SAMESITE=none without COOKIE_SECURE=true', () => {
    process.env.NODE_ENV = 'development';
    process.env.JWT_SECRET = 'a'.repeat(40);
    process.env.COOKIE_SAMESITE = 'none';
    process.env.COOKIE_SECURE = 'false';
    assert.throws(() => assertEnv(), /COOKIE_SECURE/);
  });
});
