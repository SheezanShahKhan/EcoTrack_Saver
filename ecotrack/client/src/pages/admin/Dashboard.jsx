import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ListChecks, Clock, CheckCircle2, Truck, Users, Container, AlertTriangle, ThumbsUp } from 'lucide-react';
import useFetch from '../../hooks/useFetch';
import { useRealtime } from '../../context/NotificationContext';
import { Spinner, ErrorBox, PageHeader, StatCard, Badge, Empty } from '../../components/ui';
import { fmtDateTime } from '../../utils/format';

export default function AdminDashboard() {
  const { data, loading, error, reload } = useFetch('/admin/analytics'); const bins = useFetch('/bins');
  const { socket } = useRealtime();
  useEffect(() => { if (!socket) return; const h = () => { reload(); bins.reload(); }; socket.on('notification', h); socket.on('bin:update', bins.reload); return () => { socket.off('notification', h); socket.off('bin:update', bins.reload); }; }, [socket]); // eslint-disable-line
  if (loading || bins.loading) return <Spinner />; if (error || bins.error) return <ErrorBox message={error || bins.error} onRetry={reload} />;
  const t = data.totals; const alerts = bins.data.bins.filter((b) => b.fillPercentage >= 80);
  return (
    <div className="page">
      <PageHeader title="Admin dashboard" subtitle="Live overview of complaints, collections and bins." />
      {!!alerts.length && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><AlertTriangle className="h-5 w-5" /><span className="flex-1"><b>{alerts.length} smart bin{alerts.length > 1 ? 's' : ''}</b> at 80% or above: {alerts.map((b) => `${b.binId} (${b.fillPercentage}%)`).join(', ')}</span><Link to="/admin/bins" className="btn-secondary btn-sm">Review bins</Link></div>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={ListChecks} label="Total complaints" value={t.complaints} /><StatCard icon={Clock} label="Pending review" value={t.pending} tone="bg-amber-50 text-amber-600" />
        <StatCard icon={ThumbsUp} label="Approved" value={t.approved} tone="bg-emerald-50 text-emerald-600" /><StatCard icon={Truck} label="Active collections" value={t.activeCollections} tone="bg-cyan-50 text-cyan-600" />
        <StatCard icon={CheckCircle2} label="Completed" value={t.completed} /><StatCard icon={Users} label="Citizens" value={t.citizens} tone="bg-indigo-50 text-indigo-600" />
        <StatCard icon={Users} label="Collectors" value={t.collectors} tone="bg-indigo-50 text-indigo-600" /><StatCard icon={Container} label="Bins ≥ 80%" value={alerts.length} tone="bg-red-50 text-red-600" hint={`${bins.data.bins.length} bins monitored`} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-5"><h2 className="mb-3 font-semibold">High-priority complaints</h2>
          {!data.highPriority.length ? <p className="py-6 text-center text-sm text-slate-500">No open high-priority complaints.</p> : <ul className="divide-y divide-slate-100">{data.highPriority.map((x) => (<li key={x._id} className="flex items-center justify-between py-2.5 text-sm"><div><Link to={`/admin/complaints/${x._id}`} className="font-semibold hover:text-eco">{x.complaintId}</Link><p className="text-xs text-slate-500">{x.category} · {x.citizen?.name}</p></div><Badge>{x.status}</Badge></li>))}</ul>}</section>
        <section className="card p-5"><h2 className="mb-3 font-semibold">Recent activity</h2>
          {!data.recent.length ? <p className="py-6 text-center text-sm text-slate-500">No activity yet.</p> : <ul className="space-y-3">{data.recent.map((a) => (<li key={a.id} className="flex gap-3 text-sm"><span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-eco" /><div><p><Link to={`/admin/complaints/${a.id}`} className="font-semibold hover:text-eco">{a.complaintId}</Link> is <b>{a.status}</b>{a.note && <span className="text-slate-500"> · {a.note}</span>}</p><p className="text-xs text-slate-400">{a.citizen} · {fmtDateTime(a.at)}</p></div></li>))}</ul>}</section>
      </div>
      {!t.complaints && <Empty title="No complaints yet" hint="Complaints from citizens will start filling these numbers." />}
    </div>
  );
}
