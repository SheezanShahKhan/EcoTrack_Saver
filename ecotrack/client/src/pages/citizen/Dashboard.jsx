import { Link } from 'react-router-dom';
import { FilePlus2, ListChecks, Clock, CheckCircle2, Truck } from 'lucide-react';
import useFetch from '../../hooks/useFetch';
import { useAuth } from '../../context/AuthContext';
import { Spinner, ErrorBox, Empty, PageHeader, StatCard, Badge } from '../../components/ui';
import { fmtDate } from '../../utils/format';

export default function CitizenDashboard() {
  const { user } = useAuth(); const { data, loading, error, reload } = useFetch('/reports/mine');
  if (loading) return <Spinner />; if (error) return <ErrorBox message={error} onRetry={reload} />;
  const r = data.reports; const done = r.filter((x) => x.status === 'Completed').length;
  const active = r.filter((x) => ['Assigned', 'In Progress'].includes(x.status)).length;
  const pending = r.filter((x) => ['Pending', 'Under Review', 'Approved'].includes(x.status)).length;
  const pct = r.length ? Math.round((done / r.length) * 100) : 0;
  return (
    <div className="page">
      <PageHeader title={`Hello, ${user.name.split(' ')[0]}`} subtitle="Here is where your complaints stand."><Link to="/citizen/report" className="btn-primary"><FilePlus2 className="h-4 w-4" />Report waste</Link></PageHeader>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={ListChecks} label="Total complaints" value={r.length} /><StatCard icon={Clock} label="Awaiting action" value={pending} tone="bg-amber-50 text-amber-600" />
        <StatCard icon={Truck} label="Being collected" value={active} tone="bg-cyan-50 text-cyan-600" /><StatCard icon={CheckCircle2} label="Completed" value={done} />
      </div>
      <div className="card p-5"><div className="flex justify-between text-sm"><p className="font-semibold">Collection progress</p><p className="text-slate-500">{done} of {r.length} collected</p></div>
        <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={pct} aria-valuemin="0" aria-valuemax="100"><div className="h-full rounded-full bg-eco transition-all" style={{ width: `${pct}%` }} /></div></div>
      <div><h2 className="mb-3 text-lg font-semibold">Recent complaints</h2>
        {!r.length ? <Empty title="No complaints yet" hint="Spot waste that needs collecting? Take a photo and we'll handle the rest." action={{ to: '/citizen/report', label: 'Report waste' }} /> : (
          <div className="grid gap-3">{r.slice(0, 5).map((x) => (
            <Link key={x._id} to={`/citizen/complaints/${x._id}`} className="card flex items-center gap-4 p-3 transition hover:border-eco/50">
              <img src={x.photo.url} alt="" className="h-14 w-14 rounded-xl object-cover" />
              <div className="min-w-0 flex-1"><p className="font-semibold">{x.complaintId}</p><p className="truncate text-sm text-slate-500">{x.category} · {fmtDate(x.createdAt)}</p></div><Badge>{x.status}</Badge>
            </Link>))}</div>)}</div>
    </div>
  );
}
