import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../services/api';
import MapView from './MapView';

export default function ViewportMap({
  endpoint,
  params = {},
  toMarker = (item) => item,
  height = 420,
  minZoom = Number(import.meta.env.VITE_MAP_MIN_ZOOM) || 11,
  center = [18.4386, 79.1288],
  zoom = 12,
}) {
  const [markers, setMarkers] = useState([]);
  const [tooWide, setTooWide] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(false);

  const timerRef = useRef(null);
  const abortRef = useRef(null);
  const lastBboxRef = useRef(null);
  const paramsKey = JSON.stringify(params);

  const fetchPage = useCallback(async (bbox, cursor = null, append = false) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    try {
      const { data } = await api.get(endpoint, {
        params: {
          ...JSON.parse(paramsKey),
          bbox: bbox.join(','),
          ...(cursor ? { cursor } : {}),
        },
        signal: ctrl.signal,
      });
      const mapped = (data.items || []).map(toMarker);
      setMarkers((prev) => (append ? [...prev, ...mapped] : mapped));
      setTruncated(!!data.truncated);
      setNextCursor(data.nextCursor || null);
      setTooWide(false);
    } catch (err) {
      if (err.name === 'CanceledError' || err.code === 'ERR_CANCELED') return;
      if (err.response?.status === 422 && err.response?.data?.code === 'VIEWPORT_TOO_LARGE') {
        setTooWide(true);
      }
    } finally {
      setLoading(false);
    }
  }, [endpoint, paramsKey, toMarker]);

  useEffect(() => () => {
    clearTimeout(timerRef.current);
    abortRef.current?.abort();
  }, []);

  const handleViewportChange = useCallback(({ bbox, zoom: z }) => {
    clearTimeout(timerRef.current);
    if (z < minZoom) {
      abortRef.current?.abort();
      setTooWide(true);
      return;
    }
    lastBboxRef.current = bbox;
    timerRef.current = setTimeout(() => {
      fetchPage(bbox, null, false);
    }, 400);
  }, [minZoom, fetchPage]);

  return (
    <div className="relative">
      <MapView fit={false} markers={markers} height={height} center={center} zoom={zoom} onViewportChange={handleViewportChange} />
      {tooWide && (
        <div className="pointer-events-none absolute inset-x-0 top-3 z-[400] flex justify-center">
          <span className="rounded-full bg-navy/85 px-3 py-1 text-xs font-medium text-white shadow">
            Zoom in to load items
          </span>
        </div>
      )}
      {!tooWide && truncated && (
        <div className="absolute bottom-3 left-3 z-[400] flex items-center gap-2 rounded-full bg-white/95 px-3 py-1.5 text-xs font-medium text-navy shadow ring-1 ring-slate-200">
          <span>Showing {markers.length} of many, zoom in or</span>
          {nextCursor && (
            <button type="button" className="font-semibold text-eco hover:underline" disabled={loading} onClick={() => fetchPage(lastBboxRef.current, nextCursor, true)}>
              Load more
            </button>
          )}
        </div>
      )}
    </div>
  );
}
