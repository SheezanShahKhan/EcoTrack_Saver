import toast from 'react-hot-toast';
import useFetch from '../../hooks/useFetch';
import api, { errMsg } from '../../services/api';
import { Spinner, ErrorBox, Empty, PageHeader, Badge } from '../../components/ui';
import { fmtDate } from '../../utils/format';
export default function AdminPickups() {
  const { data, loading, error, reload } = useFetch('/admin/pickups'); const col = useFetch('/admin/collectors');
  const upd = async (id, body) => { try { await api.patch(`/admin/pickups/${id}`, body); toast.success('Pickup updated'); reload(); } catch (e) { toast.error(errMsg(e)); } };
  if (loading) return <Spinner />; if (error) return <ErrorBox message={error} onRetry={reload} />;
  return (
    <div className="page"><PageHeader title="Pickup requests" subtitle="Citizen requests for scheduled collection." />
      {!data.pickups.length ? <Empty title="No pickup requests" /> : <div className="space-y-3">{data.pickups.map((p) => (
        <div key={p._id} className="card flex flex-wrap items-center gap-3 p-4"><div className="min-w-0 flex-1"><p className="font-semibold">{p.wasteType} · {p.citizen?.name}</p><p className="text-sm text-slate-500">{fmtDate(p.preferredDate)} · {p.address}</p>{p.notes && <p className="text-xs text-slate-400">{p.notes}</p>}</div>
          <Badge>{p.status}</Badge>
          <select aria-label="Assign collector" className="input w-auto py-1.5 text-xs" value={p.assignedCollector?._id || ''} onChange={(e) => e.target.value && upd(p._id, { collectorId: e.target.value })}><option value="">Collector…</option>{col.data?.collectors.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}</select>
          <select aria-label="Status" className="input w-auto py-1.5 text-xs" value={p.status} onChange={(e) => upd(p._id, { status: e.target.value, ...(e.target.value === 'Scheduled' && { scheduledDate: p.preferredDate }) })}>{['Pending', 'Approved', 'Scheduled', 'Completed', 'Cancelled'].map((s) => <option key={s}>{s}</option>)}</select></div>))}</div>}
    </div>
  );
}
