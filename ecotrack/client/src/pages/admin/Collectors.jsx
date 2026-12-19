import { useState } from 'react';
import toast from 'react-hot-toast';
import { UserPlus } from 'lucide-react';
import useFetch from '../../hooks/useFetch';
import api, { errMsg } from '../../services/api';
import { Spinner, ErrorBox, Empty, PageHeader, Badge, Modal } from '../../components/ui';

export default function Collectors() {
  const { data, loading, error, reload } = useFetch('/admin/collectors'); const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', email: '', password: '', phone: '', vehicleNumber: '', zone: '' }); const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const create = async (e) => { e.preventDefault(); setBusy(true); try { await api.post('/admin/collectors', f); toast.success('Collector account created'); setOpen(false); setF({ name: '', email: '', password: '', phone: '', vehicleNumber: '', zone: '' }); reload(); } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); } };
  return (
    <div className="page"><PageHeader title="Waste collectors" subtitle="Create accounts and see current workload."><button className="btn-primary" onClick={() => setOpen(true)}><UserPlus className="h-4 w-4" />Add collector</button></PageHeader>
      {loading ? <Spinner /> : error ? <ErrorBox message={error} onRetry={reload} /> : !data.collectors.length ? <Empty title="No collectors yet" hint="Add a collector so approved complaints can be assigned." /> : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{data.collectors.map((c) => (<div key={c._id} className="card space-y-2 p-5"><div className="flex items-start justify-between"><div><p className="font-semibold">{c.name}</p><p className="text-sm text-slate-500">{c.email}</p></div><Badge tone={c.isActive ? 'Normal' : 'Cancelled'}>{c.isActive ? 'Active' : 'Deactivated'}</Badge></div>
          <dl className="grid grid-cols-3 gap-2 text-center text-xs"><div className="rounded-xl bg-slate-50 p-2"><dd className="text-lg font-bold">{c.openTasks}</dd><dt className="text-slate-500">Open</dt></div><div className="rounded-xl bg-slate-50 p-2"><dd className="text-lg font-bold">{c.profile?.completedCount ?? 0}</dd><dt className="text-slate-500">Done</dt></div><div className="rounded-xl bg-slate-50 p-2"><dd className="truncate text-sm font-bold">{c.profile?.zone || '—'}</dd><dt className="text-slate-500">Zone</dt></div></dl>
          <p className="text-xs text-slate-400">{c.phone || 'No phone'} · {c.profile?.vehicleNumber || 'No vehicle'}</p></div>))}</div>)}
      <Modal open={open} onClose={() => setOpen(false)} title="Add collector"><form onSubmit={create} className="space-y-3">
        {[['name', 'Full name', 'text'], ['email', 'Email', 'email'], ['password', 'Temporary password (8+ characters)', 'password'], ['phone', 'Phone', 'text'], ['vehicleNumber', 'Vehicle number', 'text'], ['zone', 'Zone', 'text']].map(([k, l, t]) => (<div key={k}><label className="label" htmlFor={`c-${k}`}>{l}</label><input id={`c-${k}`} type={t} className="input" required={['name', 'email', 'password'].includes(k)} minLength={k === 'password' ? 8 : undefined} value={f[k]} onChange={set(k)} /></div>))}
        <button className="btn-primary w-full" disabled={busy}>Create collector</button></form></Modal>
    </div>
  );
}
