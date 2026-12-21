import WasteReport from '../models/WasteReport.js';
import { env } from '../config/env.js';
import { haversineMeters } from '../utils/geo.js';

export const BLOCKING_FLAGS = new Set([
  'duplicate-image',
  'duplicate-image-other-user',
  'impossible-travel',
  'stale-capture',
]);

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
