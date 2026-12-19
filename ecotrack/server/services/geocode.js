/** Reverse geocoding via OpenStreetMap Nominatim. Returns nulls (never made-up text) if unavailable. */
export async function reverseGeocode(lat, lng) {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`, {
      headers: { 'User-Agent': process.env.GEOCODER_USER_AGENT || 'EcoTrack/1.0 (student project)', 'Accept-Language': 'en' },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const d = await r.json(); const a = d.address || {};
    return { available: true, address: d.display_name || null, area: a.suburb || a.neighbourhood || a.city_district || a.village || a.town || a.city || a.county || null };
  } catch { return { available: false, address: null, area: null }; }
}
