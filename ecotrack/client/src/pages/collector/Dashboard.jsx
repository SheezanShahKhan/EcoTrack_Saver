import { useEffect } from 'react';
import { ClipboardList, Truck, CheckCircle2, Container } from 'lucide-react';
import toast from 'react-hot-toast';
import useFetch from '../../hooks/useFetch';
import api, { errMsg } from '../../services/api';
import { useRealtime } from '../../context/NotificationContext';
import { Spinner, ErrorBox, PageHeader, StatCard, Badge } from '../../components/ui';
import MapView from '../../components/MapView';
import { TaskList } from './Tasks';

export default function CollectorDashboard() {
  const t = useFetch('/collector/tasks', { scope: 'active' }); const c = useFetch('/collector/tasks', { scope: 'completed' }); const b = useFetch('/bins');
  const { socket } = useRealtime();
  useEffect(() => { if (!socket) return; const h = () => b.reload(); socket.on('bin:update', h); return () => socket.off('bin:update', h); }, [socket]); // eslint-disable-line
  if (t.loading || c.loading || b.loading) return <Spinner />;
  if (t.error || c.error || b.error) return <ErrorBox message={t.error || c.error || b.error} onRetry={() => { t.reload(); c.reload(); b.reload(); }} />;
  const active = t.data.tasks; const inProg = active.filter((x) => x.taskStatus === 'In Progress').length;
  const empty = async (bin) => { try { await api.post(`/bins/${bin._id}/empty`); toast.success(`${bin.binId} marked as emptied`); b.reload(); } catch (e) { toast.error(errMsg(e)); } };
  const markers = [...active.filter((x) => x.capture.lat != null).map((x) => ({ id: x._id, lat: x.capture.lat, lng: x.capture.lng, title: x.complaintId, subtitle: x.category, color: x.priority === 'High' ? '#DC2626' : '#16A34A', link: `/collector/tasks/${x._id}` })),
    ...b.data.bins.map((x) => ({ id: x._id, lat: x.location.lat, lng: x.location.lng, title: `Bin ${x.binId}`, subtitle: `${x.fillPercentage}% full`, color: '#06B6D4' }))];
  return (
    <div className="page">
      <PageHeader title="Collector dashboard" subtitle="Your assigned work for today." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={ClipboardList} label="Open tasks" value={active.length} /><StatCard icon={Truck} label="In progress" value={inProg} tone="bg-cyan-50 text-cyan-600" />
        <StatCard icon={CheckCircle2} label="Completed" value={c.data.tasks.length} /><StatCard icon={Container} label="Assigned bins" value={b.data.bins.length} tone="bg-amber-50 text-amber-600" />
      </div>
      <MapView markers={markers} height={340} />
      <section><h2 className="mb-3 text-lg font-semibold">Active tasks</h2><TaskList /></section>
      {!!b.data.bins.length && <section><h2 className="mb-3 text-lg font-semibold">Smart bins to empty</h2>
        <div className="grid gap-3 md:grid-cols-2">{b.data.bins.map((x) => (<div key={x._id} className="card flex items-center justify-between gap-3 p-4"><div><p className="font-semibold">{x.binId} <Badge>{x.status}</Badge></p><p className="text-sm text-slate-500">{x.name} · {x.fillPercentage}% full</p></div><button className="btn-primary btn-sm" onClick={() => empty(x)}>Mark emptied</button></div>))}</div></section>}
    </div>
  );
}
