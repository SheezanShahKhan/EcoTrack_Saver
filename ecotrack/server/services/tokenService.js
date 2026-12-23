import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import RefreshToken from '../models/RefreshToken.js';
import User from '../models/User.js';
import { env } from '../config/env.js';
import { httpError } from '../utils/helpers.js';

export const sha256Hex = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

export function signAccessToken(user) {
  return jwt.sign(
    { id: user.id || String(user._id), tv: user.tokenVersion ?? 0 },
    process.env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN },
  );
}

function cookieOptions(maxAge) {
  return {
    httpOnly: true,
    path: '/api/auth',
    sameSite: env.COOKIE_SAMESITE,
    secure: env.COOKIE_SECURE,
    ...(maxAge !== undefined ? { maxAge } : {}),
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  };
}

export function clearRefreshCookie(res) {
  res.clearCookie('eco_rt', cookieOptions());
}

export async function issueRefresh(res, user, req, family = crypto.randomUUID()) {
  const raw = crypto.randomBytes(32).toString('base64url');
  const maxAge = env.REFRESH_TOKEN_DAYS * 86400 * 1000;
  const expiresAt = new Date(Date.now() + maxAge);
  const doc = await RefreshToken.create({
    user: user._id,
    tokenHash: sha256Hex(raw),
    family,
    expiresAt,
    ip: req.ip?.slice(0, 64),
    userAgent: String(req.get?.('user-agent') || '').slice(0, 200),
  });
  res.cookie('eco_rt', raw, cookieOptions(maxAge));
  return doc;
}

export async function revokeFamily(family) {
  await RefreshToken.updateMany({ family, revokedAt: null }, { $set: { revokedAt: new Date() } });
}

export async function revokeAllForUser(userId) {
  await RefreshToken.updateMany({ user: userId, revokedAt: null }, { $set: { revokedAt: new Date() } });
}

export async function rotateRefresh(req, res) {
  const raw = req.cookies?.eco_rt;
  if (!raw) throw httpError(401, 'Invalid refresh token', 'REFRESH_INVALID');
  const h = sha256Hex(raw);
  const now = new Date();
  const doc = await RefreshToken.findOneAndUpdate(
    { tokenHash: h, revokedAt: null, expiresAt: { $gt: now } },
    { $set: { revokedAt: now } },
  );
  if (doc) {
    const user = await User.findById(doc.user);
    if (!user || !user.isActive) {
      await revokeFamily(doc.family);
      clearRefreshCookie(res);
      throw httpError(user ? 403 : 401, user ? 'This account has been deactivated' : 'Account unavailable', 'REFRESH_INVALID');
    }
    const created = await issueRefresh(res, user, req, doc.family);
    await RefreshToken.updateOne({ _id: doc._id }, { $set: { replacedBy: created._id } });
    return { token: signAccessToken(user), user };
  }

  const old = await RefreshToken.findOne({ tokenHash: h });
  if (!old) {
    clearRefreshCookie(res);
    throw httpError(401, 'Invalid refresh token', 'REFRESH_INVALID');
  }
  if (old.revokedAt && old.replacedBy && now - old.revokedAt <= env.REFRESH_REUSE_GRACE_SECONDS * 1000) {
    throw httpError(401, 'Refresh token already rotated', 'REFRESH_RACE');
  }
  if (old.revokedAt) {
    await revokeFamily(old.family);
    clearRefreshCookie(res);
    throw httpError(401, 'Refresh token reused', 'REFRESH_REUSED');
  }
  clearRefreshCookie(res);
  throw httpError(401, 'Refresh token expired', 'REFRESH_INVALID');
}

export function originGuard(req, res, next) {
  const origin = req.headers.origin;
  if (!origin) return next();
  if (!env.CLIENT_URL.includes(origin)) return next(httpError(403, 'Origin not allowed', 'ORIGIN_FORBIDDEN'));
  next();
}
