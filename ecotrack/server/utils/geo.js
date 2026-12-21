const R_EARTH_M = 6371000;
const toRad = (deg) => (deg * Math.PI) / 180;

function extractLatLng(pt) {
  if (Array.isArray(pt?.coordinates)) return { lat: pt.coordinates[1], lng: pt.coordinates[0] };
  return { lat: pt.lat, lng: pt.lng };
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
