import useFetch from '../../hooks/useFetch';
import { Spinner, ErrorBox, PageHeader, Empty } from '../../components/ui';
import MapView from '../../components/MapView';
export default function CollectorMap() {
  const { data, loading, error, reload } = useFetch('/collector/tasks', { scope: 'active' });
  if (loading) return <Spinner />; if (error) return <ErrorBox message={error} onRetry={reload} />;
  const m = data.tasks.filter((t) => t.capture.lat != null).map((t) => ({ id: t._id, lat: t.capture.lat, lng: t.capture.lng, title: t.complaintId, subtitle: `${t.category} · ${t.capture.address || ''}`, color: t.priority === 'High' ? '#DC2626' : '#16A34A', link: `/collector/tasks/${t._id}` }));
  return (<div className="page"><PageHeader title="Location map" subtitle="Tap a marker for details and directions. Red markers are high priority." />{m.length ? <MapView markers={m} height={560} /> : <Empty title="Nothing to map" hint="Assigned tasks with GPS coordinates will appear here." />}</div>);
}
