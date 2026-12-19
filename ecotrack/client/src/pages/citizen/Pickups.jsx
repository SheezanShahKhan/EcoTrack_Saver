import { useState } from 'react';
import toast from 'react-hot-toast';
import useFetch from '../../hooks/useFetch';
import api, { errMsg } from '../../services/api';
import { Spinner, ErrorBox, Empty, PageHeader, Badge } from '../../components/ui';
import { fmtDate } from '../../utils/format';
const TYPES = ['Household', 'Recyclables', 'Garden', 'Bulky', 'E-waste'];
export default function Pickups() {
  const { data, loading, error, reload } = useFetch('/pickups/mine');
  const [f, setF] = useState({ wasteType: 'Household', preferredDate: '', address: '', notes: '' }); const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => { e.preventDefault(); setBusy(true); try { await api.post('/pickups', f); toast.success('Pickup requested'); setF({ ...f, notes: '', address: '' }); reload(); } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); } };
  return (
    <div className="page">
      <PageHeader title="Pickup requests" subtitle="Ask for a scheduled collection at your address." />
      <div className="grid gap-6 lg:grid-cols-5">
        <form onSubmit={submit} className="card space-y-4 p-5 lg:col-span-2">
          <div><label className="label" htmlFor="t">Waste type</label><select id="t" className="input" value={f.wasteType} onChange={set('wasteType')}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
          <div><label className="label" htmlFor="d">Preferred date</label><input id="d" type="date" className="input" required min={new Date().toISOString().slice(0, 10)} value={f.preferredDate} onChange={set('preferredDate')} /></div>
          <div><label className="label" htmlFor="a">Pickup address</label><input id="a" className="input" required value={f.address} onChange={set('address')} /></div>
          <div><label className="label" htmlFor="n">Notes</label><textarea id="n" className="input" maxLength={500} value={f.notes} onChange={set('notes')} /></div>
          <button className="btn-primary w-full" disabled={busy}>Request pickup</button>
        </form>
        <div className="space-y-3 lg:col-span-3">
          {loading ? <Spinner /> : error ? <ErrorBox message={error} onRetry={reload} /> : !data.pickups.length ? <Empty title="No pickup requests" hint="Requests you make will be listed with their status." /> :
            data.pickups.map((p) => (<div key={p._id} className="card flex items-center justify-between gap-3 p-4"><div><p className="font-semibold">{p.wasteType}</p><p className="text-sm text-slate-500">{fmtDate(p.preferredDate)} · {p.address}</p>{p.scheduledDate && <p className="text-xs text-eco-dark">Scheduled {fmtDate(p.scheduledDate)}</p>}</div><Badge>{p.status}</Badge></div>))}
        </div>
      </div>
    </div>
  );
}
