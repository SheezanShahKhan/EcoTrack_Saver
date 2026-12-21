import crypto from 'crypto';
import SmartBin from '../models/SmartBin.js';
import { env } from '../config/env.js';
import { httpError } from '../utils/helpers.js';
import { sha256Hex } from './tokenService.js';

let legacyWarned = false;

export function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export async function rotateKey(binId) {
  const bin = await SmartBin.findById(binId);
  if (!bin) throw httpError(404, 'Bin not found');
  const key = `ecb_${crypto.randomBytes(24).toString('base64url')}`;
  const now = new Date();
  bin.apiKeyHash = sha256Hex(key);
  bin.apiKeyPrefix = key.slice(0, 12);
  bin.apiKeyRotatedAt = now;
  bin.apiKeyRevokedAt = null;
  await bin.save();
  return { key, prefix: bin.apiKeyPrefix, rotatedAt: now };
}

export async function revokeKey(binId) {
  const bin = await SmartBin.findById(binId);
  if (!bin) throw httpError(404, 'Bin not found');
  bin.apiKeyRevokedAt = new Date();
  await bin.save();
  return { ok: true };
}

export async function authenticateIngest(presented, bodyBinId) {
  if (!presented) throw httpError(401, 'Invalid device key', 'DEVICE_KEY_INVALID');
  const targetBinId = String(bodyBinId || '').toUpperCase();
  const bin = await SmartBin.findOne({ apiKeyHash: sha256Hex(presented), apiKeyRevokedAt: null }).select('+apiKeyHash');
  if (bin) {
    if (targetBinId !== bin.binId) throw httpError(401, 'Invalid device key', 'DEVICE_KEY_INVALID');
    return bin;
  }
  if (env.LEGACY_DEVICE_KEY_ENABLED && process.env.DEVICE_API_KEY && safeEqual(presented, process.env.DEVICE_API_KEY)) {
    const legacyBin = await SmartBin.findOne({ binId: targetBinId });
    if (!legacyBin) throw httpError(404, 'Unknown binId');
    if (!legacyWarned) {
      console.warn('Warning: legacy DEVICE_API_KEY in use; migrate to per-bin keys');
      legacyWarned = true;
    }
    return legacyBin;
  }
  throw httpError(401, 'Invalid device key', 'DEVICE_KEY_INVALID');
}
