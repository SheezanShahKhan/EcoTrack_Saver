import { httpError } from './helpers.js';

/** Validates capture metadata sent with an evidence photo. Never invents values. */
export function parseCapture(b) {
  const num = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
  const lat = num(b.lat), lng = num(b.lng);
  const hasGps = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const isLive = b.captureSource === 'live-camera';
  let capturedAt = null;
  if (b.capturedAt) {
    capturedAt = new Date(b.capturedAt);
    if (isNaN(capturedAt) || capturedAt.getTime() > Date.now() + 120000) throw httpError(400, 'Invalid capture timestamp');
  }
  if (isLive && !capturedAt) throw httpError(400, 'Live camera captures must include the capture time');
  const accuracy = num(b.accuracy);
  return {
    source: isLive ? 'live-camera' : 'gallery-upload',
    capturedAt: isLive ? capturedAt : null,
    lat: hasGps ? lat : null,
    lng: hasGps ? lng : null,
    accuracy: Number.isFinite(accuracy) ? accuracy : null,
    address: (b.address || '').toString().slice(0, 300),
    area: (b.area || '').toString().slice(0, 120),
    locationPermission: ['granted', 'denied', 'unavailable'].includes(b.locationPermission) ? b.locationPermission : hasGps ? 'granted' : 'unavailable',
    verified: isLive && hasGps,
  };
}
export const geoFrom = (c) => (c.lat !== null && c.lng !== null ? { type: 'Point', coordinates: [c.lng, c.lat] } : undefined);
