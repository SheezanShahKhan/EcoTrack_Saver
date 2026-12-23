import { httpError } from './helpers.js';

const R_EARTH_M = 6371000;
const toRad = (deg) => (deg * Math.PI) / 180;

function extractLatLng(pt) {
  if (Array.isArray(pt?.coordinates)) return { lat: pt.coordinates[1], lng: pt.coordinates[0] };
  return { lat: pt.lat, lng: pt.lng };
}

export function isValidLatLng(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

export function toPoint(lng, lat) {
  return { type: 'Point', coordinates: [lng, lat] };
}

export function haversineMeters(a, b) {
  const p1 = extractLatLng(a);
  const p2 = extractLatLng(b);
  const dLat = toRad(p2.lat - p1.lat);
  const dLng = toRad(p2.lng - p1.lng);
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLng / 2);
  const h = s1 * s1 + Math.cos(toRad(p1.lat)) * Math.cos(toRad(p2.lat)) * s2 * s2;
  return 2 * R_EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bboxPolygon(w, s, e, n) {
  return {
    type: 'Polygon',
    coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]],
  };
}

export function bboxFilter(field, [w, s, e, n]) {
  if (w > e) {
    return {
      $or: [
        { [field]: { $geoWithin: { $geometry: bboxPolygon(w, s, 180, n) } } },
        { [field]: { $geoWithin: { $geometry: bboxPolygon(-180, s, e, n) } } },
      ],
    };
  }
  return { [field]: { $geoWithin: { $geometry: bboxPolygon(w, s, e, n) } } };
}

export function orderNearest(origin, stops) {
  const remaining = [...stops];
  const ordered = [];
  let cur = origin;
  while (remaining.length) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const d = haversineMeters(cur, remaining[i]);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    const [next] = remaining.splice(bestIdx, 1);
    ordered.push(next);
    cur = next;
  }
  return ordered;
}

export function parseBbox(raw, maxSpan = 20) {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw httpError(422, 'bbox=w,s,e,n is required', 'BBOX_INVALID');
  }
  const parts = raw.split(',').map((p) => (p.trim() === '' ? NaN : Number(p)));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    throw httpError(422, 'bbox must be 4 finite numbers', 'BBOX_INVALID');
  }
  const [w, s, e, n] = parts;
  if (w < -180 || w > 180 || e < -180 || e > 180 || s < -90 || s > 90 || n < -90 || n > 90 || s >= n || w === e) {
    throw httpError(422, 'Invalid bounding box coordinates', 'BBOX_INVALID');
  }
  const latSpan = n - s;
  const lngSpan = w < e ? e - w : (180 - w) + (e + 180);
  if (latSpan > maxSpan || lngSpan > maxSpan) {
    throw httpError(422, `Viewport span exceeds ${maxSpan} degrees`, 'VIEWPORT_TOO_LARGE');
  }
  return [w, s, e, n];
}
