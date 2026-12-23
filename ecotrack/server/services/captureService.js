import crypto from 'crypto';
import WasteReport from '../models/WasteReport.js';
import CaptureToken from '../models/CaptureToken.js';
import { env } from '../config/env.js';
import { haversineMeters } from '../utils/geo.js';
import { httpError } from '../utils/helpers.js';
import { oid } from '../utils/sanitize.js';
import { sha256Hex } from './tokenService.js';

export const BLOCKING_FLAGS = new Set([
  'duplicate-image',
  'duplicate-image-other-user',
  'impossible-travel',
  'stale-capture',
]);

export async function issueToken({ user, purpose, targetId, mode = 'standard', req }) {
  if (!['report', 'completion'].includes(purpose)) {
    throw httpError(422, 'purpose must be report or completion');
  }
  if (!['standard', 'field'].includes(mode)) {
    throw httpError(422, 'mode must be standard or field');
  }

  let incidentId;
  let validTargetId;

  if (user.role === 'citizen') {
    if (purpose !== 'report' || targetId || mode !== 'standard') {
      throw httpError(403, 'Citizens may only issue standard report capture tokens');
    }
  } else if (user.role === 'collector') {
    if (purpose !== 'completion') {
      throw httpError(403, 'Collectors may only issue completion capture tokens');
    }
    validTargetId = oid(targetId);
    if (!validTargetId) throw httpError(422, 'Valid targetId is required');
    const rep = await WasteReport.findOne({ _id: validTargetId, assignedCollector: user.id }).select('taskStatus incident').lean();
    if (!rep) throw httpError(404, 'Task not found or not assigned to you');
    if (!['Accepted', 'In Progress'].includes(rep.taskStatus)) {
      throw httpError(409, 'Task must be Accepted or In Progress to issue a capture token', 'INVALID_TRANSITION');
    }
    incidentId = rep.incident;
  } else {
    throw httpError(403, 'Role cannot issue capture tokens');
  }

  const raw = crypto.randomBytes(32).toString('base64url');
  const issuedAt = new Date();
  const ttlSeconds = purpose === 'completion' && mode === 'field'
    ? env.CAPTURE_TOKEN_FIELD_TTL_HOURS * 3600
    : env.CAPTURE_TOKEN_TTL_SECONDS;
  const expiresAt = new Date(issuedAt.getTime() + ttlSeconds * 1000);

  await CaptureToken.create({
    user: user.id,
    purpose,
    target: validTargetId,
    incident: incidentId,
    mode,
    tokenHash: sha256Hex(raw),
    issuedAt,
    expiresAt,
    ip: req?.ip?.slice(0, 64),
    userAgent: String(req?.get?.('user-agent') || '').slice(0, 200),
  });

  return { captureToken: raw, issuedAt, expiresAt, ttlSeconds };
}

/**
 * Consumes a single-use capture token atomically.
 * Note: proves server-issued freshness, single use, and binding to user/purpose/target — NOT camera origin.
 */
export async function consumeToken({ raw, userId, purpose, targetId, capturedAt, offlineQueued = false, now = new Date() }) {
  if (!raw) {
    if (offlineQueued) {
      return { attested: false, trust: 'offline-queued', flags: ['offline-queued', 'no-token'] };
    }
    if (env.CAPTURE_TOKEN_MODE === 'report-only') {
      return { attested: true, reportOnlyNoToken: true, trust: 'unattested', flags: ['no-token'] };
    }
    return { attested: false, trust: 'unattested', flags: ['no-token'] };
  }

  const filter = {
    tokenHash: sha256Hex(raw),
    user: userId,
    purpose,
    usedAt: null,
    expiresAt: { $gt: now },
  };
  if (purpose === 'completion') filter.target = targetId;

  const tok = await CaptureToken.findOneAndUpdate(filter, { $set: { usedAt: now } }, { new: true });
  if (!tok) {
    if (offlineQueued) {
      return { attested: false, trust: 'offline-queued', flags: ['offline-queued', 'token-expired'] };
    }
    throw httpError(409, 'Capture session expired or already used. Retake the photo.', 'CAPTURE_TOKEN_INVALID');
  }

  if (capturedAt) {
    const skewMs = env.CAPTURE_CLOCK_SKEW_SECONDS * 1000;
    const t = new Date(capturedAt).getTime();
    if (t < new Date(tok.issuedAt).getTime() - skewMs || t > now.getTime() + skewMs) {
      return { attested: false, trust: 'unattested', flags: ['capture-outside-token-window'], tokenId: tok._id };
    }
  }

  return {
    attested: true,
    trust: 'attested',
    flags: offlineQueued ? ['offline-queued'] : [],
    tokenId: tok._id,
  };
}

export async function evaluateCapture({ userId, role, capture, sha256, now = new Date(), offlineQueued = false }) {
  const flags = [];
  let duplicateOf = null;

  if (sha256) {
    const dup = await WasteReport.findOne({ 'photo.sha256': sha256 }).select('citizen').lean();
    if (dup) {
      duplicateOf = dup._id;
      flags.push(String(dup.citizen) === String(userId) ? 'duplicate-image' : 'duplicate-image-other-user');
    }
  }

  if (capture.lat !== null && capture.lng !== null && role !== 'collector') {
    const prev = await WasteReport.findOne({ citizen: userId, 'capture.lat': { $ne: null } })
      .sort('-createdAt')
      .select('capture createdAt')
      .lean();
    if (prev?.capture?.lat != null && prev?.capture?.lng != null) {
      const tPrev = new Date(prev.capture.capturedAt || prev.createdAt).getTime();
      const tNow = new Date(capture.capturedAt || now).getTime();
      const dtH = Math.max(Math.abs(tNow - tPrev) / 3.6e6, 1 / 3600);
      const distKm = haversineMeters({ lat: prev.capture.lat, lng: prev.capture.lng }, { lat: capture.lat, lng: capture.lng }) / 1000;
      if (dtH * 60 <= env.IMPOSSIBLE_TRAVEL_WINDOW_MINUTES && distKm >= 1 && distKm / dtH > env.IMPOSSIBLE_TRAVEL_KMH) {
        flags.push('impossible-travel');
      }
    }
  }

  if (capture.accuracy !== null && capture.accuracy > 100) flags.push('low-accuracy');
  if (capture.source === 'live-camera' && !offlineQueued && capture.capturedAt) {
    if (now.getTime() - new Date(capture.capturedAt).getTime() > env.STALE_CAPTURE_MINUTES * 60000) {
      flags.push('stale-capture');
    }
  }
  if (capture.source === 'gallery-upload') flags.push('gallery-source');

  return { flags, duplicateOf, hasBlocking: flags.some((f) => BLOCKING_FLAGS.has(f)) };
}
