import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Navigation, Download } from 'lucide-react';
import useFetch from '../../hooks/useFetch';
import { useAuth } from '../../context/AuthContext';
import { useRealtime } from '../../context/NotificationContext';
import { API_URL } from '../../services/api';
import { Spinner, ErrorBox, Empty, PageHeader, Badge } from '../../components/ui';
import { fmtDateTime } from '../../utils/format';

export default function Queue() {
  const { user } = useAuth();
  const [coords, setCoords] = useState(null);
  const { socket } = useRealtime();

  useEffect(() => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => {},
      { enableHighAccuracy: true, timeout: 5000 },
    );
  }, []);

  const params = coords ? { lat: coords.lat, lng: coords.lng } : {};
  const { data, loading, error, stale, reload } = useFetch('/collector/queue', params, { snapshotKey: user?._id ? `queue:${user._id}` : undefined });
  const { data: routeData } = useFetch(coords ? '/collector/route' : null, params);

  useEffect(() => {
    if (!socket) return;
    const onUpdate = () => reload();
    socket.on('queue:update', onUpdate);
    socket.on('incident:update', onUpdate);
    return () => {
      socket.off('queue:update', onUpdate);
      socket.off('incident:update', onUpdate);
    };
  }, [socket, reload]);

  if (loading) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;

  const items = data?.items || [];
  const ungeolocated = data?.ungeolocated || [];
  const legs = routeData?.legs || [];

  return (
    <div className="page">
      <PageHeader title="Priority queue" subtitle="Assigned incidents and full smart bins ordered by priority and distance.">
        {stale && <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-800">Offline copy from {fmtDateTime(stale)}</span>}
        {routeData?.gpxPath && (
          <a href={`${API_URL}${routeData.gpxPath}`} className="btn-ghost btn-sm" target="_blank" rel="noreferrer">
            <Download className="h-4 w-4" />Export GPX
          </a>
        )}
      </PageHeader>

      {legs.length > 0 && (
        <div className="card flex flex-wrap items-center gap-2 p-4">
          <span className="text-sm font-medium text-navy">Route legs:</span>
          {legs.map((leg, i) => (
            <a key={i} href={leg.googleMapsUrl} target="_blank" rel="noreferrer" className="btn-primary btn-sm">
              <Navigation className="h-3.5 w-3.5" />Leg {i + 1} (stops {leg.stopSeqs.join(', ')})
            </a>
          ))}
        </div>
      )}

      {!items.length && !ungeolocated.length ? (
        <Empty title="Queue is empty" hint="Assigned incidents and bins >= 80% full will appear here." />
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <div key={`${item.type}-${item.id}`} className="card flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-navy">{item.code}</span>
                  <Badge>{item.priority}</Badge>
                  {item.status && <Badge>{item.status}</Badge>}
                </div>
                <p className="text-sm text-slate-600">{item.title}</p>
                <p className="flex items-center gap-1 text-xs text-slate-400">
                  <MapPin className="h-3.5 w-3.5" />{item.address || 'Coordinates only'}
                  {item.distanceM != null && ` · ${item.distanceM} m away`}
                  {item.sla?.dueAt && ` · Due ${fmtDateTime(item.sla.dueAt)}`}
                </p>
              </div>
              {item.type === 'incident' && item.primaryReportId && (
                <Link to={`/collector/tasks/${item.primaryReportId}`} className="btn-primary btn-sm">Open task</Link>
              )}
            </div>
          ))}
          {ungeolocated.length > 0 && (
            <div className="space-y-2 pt-2">
              <h2 className="text-sm font-semibold text-slate-500">Ungeolocated incidents</h2>
              {ungeolocated.map((item) => (
                <div key={item.id} className="card flex items-center justify-between gap-3 p-4">
                  <div>
                    <p className="font-semibold text-navy">{item.code} · {item.title}</p>
                    <p className="text-xs text-slate-400">No GPS coordinates</p>
                  </div>
                  {item.primaryReportId && <Link to={`/collector/tasks/${item.primaryReportId}`} className="btn-ghost btn-sm">Open</Link>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
