import GeocodeCache from '../models/GeocodeCache.js';
import { env } from '../config/env.js';

export function gridKey(lat, lng) {
  const rLat = Number(Number(lat).toFixed(4));
  const rLng = Number(Number(lng).toFixed(4));
  return { key: `${rLat.toFixed(4)},${rLng.toFixed(4)}`, lat: rLat, lng: rLng };
}

export async function fetchReverse(lat, lng) {
  const base = (env.GEOCODER_URL || 'https://nominatim.openstreetmap.org').replace(/\/$/, '');
  const r = await fetch(`${base}/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`, {
    headers: { 'User-Agent': env.GEOCODER_USER_AGENT || 'EcoTrack/1.0 (student project)', 'Accept-Language': 'en' },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) {
    const err = new Error(`HTTP ${r.status}`);
    err.status = r.status;
    throw err;
  }
  const d = await r.json();
  const a = d.address || {};
  return {
    available: true,
    address: d.display_name || null,
    area: a.suburb || a.neighbourhood || a.city_district || a.village || a.town || a.city || a.county || null,
  };
}

/** Reverse geocoding via OpenStreetMap Nominatim. Returns nulls (never made-up text) if unavailable. */
export async function reverseGeocode(lat, lng) {
  try {
    return await fetchReverse(lat, lng);
  } catch {
    return { available: false, address: null, area: null };
  }
}

export async function enqueueGeocode({ lat, lng, userId }) {
  const { key, lat: cLat, lng: cLng } = gridKey(lat, lng);
  const now = new Date();
  const update = {
    $setOnInsert: {
      key,
      lat: cLat,
      lng: cLng,
      status: 'pending',
      nextAttemptAt: now,
      expiresAt: new Date(now.getTime() + 3600000),
    },
  };
  if (userId) {
    update.$push = { waiters: { $each: [userId], $slice: -20 } };
  }
  await GeocodeCache.updateOne({ key }, update, { upsert: true });
  return key;
}

export async function reverseGeocodeCached({ lat, lng, userId, inlineWaitMs = env.GEOCODE_INLINE_WAIT_MS }) {
  const { key } = gridKey(lat, lng);
  const doc = await GeocodeCache.findOne({ key }).lean();
  if (doc?.status === 'ok') {
    return { available: true, address: doc.address || null, area: doc.area || null, cached: true };
  }
  if (doc?.status === 'failed') {
    return { available: false, address: null, area: null, cached: true };
  }

  await enqueueGeocode({ lat, lng, userId });

  const deadline = Date.now() + inlineWaitMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 250));
    const cur = await GeocodeCache.findOne({ key }).lean();
    if (cur?.status === 'ok') {
      return { available: true, address: cur.address || null, area: cur.area || null, cached: false };
    }
    if (cur?.status === 'failed') {
      return { available: false, address: null, area: null, cached: false };
    }
  }

  return { available: false, address: null, area: null, pending: true, key, cached: false };
}
