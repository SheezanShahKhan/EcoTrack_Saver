import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Plus, RefreshCw, FlaskConical, UserPlus, AlertTriangle } from 'lucide-react';
import useFetch from '../../hooks/useFetch';
import api, { errMsg } from '../../services/api';
import { useRealtime } from '../../context/NotificationContext';
import { Spinner, ErrorBox, Empty, PageHeader, Badge, Modal } from '../../components/ui';
import MapView from '../../components/MapView';
import { fmtDateTime } from '../../utils/format';

const color = (p) => (p >= 90 ? '#DC2626' : p >= 80 ? '#F59E0B' : '#16A34A');
export default function Bins() {
  const { data, loading, error, reload } = useFetch('/bins'); const col = useFetch('/admin/collectors'); const { socket } = useRealtime();
  const [adding, setAdding] = useState(false); const [f, setF] = useState({ binId: '', name: '', lat: '', lng: '', fillPercentage: 0 });
  useEffect(() => { if (!socket) return; socket.on('bin:update', reload); return () => socket.off('bin:update', reload); }, [socket]); // eslint-disable-line
  const run = async (fn, msg) => { try { await fn(); if (msg) toast.success(msg); reload(); } catch (e) { toast.error(errMsg(e)); } };
  const add = (e) => { e.preventDefault(); run(async () => { await api.post('/bins', { ...f, lat: Number(f.lat), lng: Number(f.lng), fillPercentage: Number(f.fillPercentage), address: f.name }); setAdding(false); setF({ binId: '', name: '', lat: '', lng: '', fillPercentage: 0 }); }, 'Bin added'); };
  if (loading) return <Spinner />; if (error) return <ErrorBox message={error} onRetry={reload} />;
  const bins = data.bins; const hot = bins.filter((b) => b.fillPercentage >= 80);
  return (
    <div className="page">
      <PageHeader title="Smart bin monitoring" subtitle="Alerts at 80%, high priority at 90%.">
        <button className="btn-ghost" onClick={() => run(() => api.post('/bins/simulate'), 'Simulated sensor tick applied')}><FlaskConical className="h-4 w-4" />Run simulated reading</button>
        <button className="btn-primary" onClick={() => setAdding(true)}><Plus className="h-4 w-4" />Add bin</button></PageHeader>
      {!!hot.length && <div role="alert" className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><AlertTriangle className="h-5 w-5" /><span><b>{hot.length}</b> bin{hot.length > 1 ? 's need' : ' needs'} collection: {hot.map((b) => `${b.binId} ${b.fillPercentage}%`).join(', ')}</span></div>}
      {bins.some((b) => b.isSimulated) && <p className="flex items-center gap-2 rounded-xl bg-violet-50 p-3 text-xs text-violet-800"><FlaskConical className="h-4 w-4" />Bins tagged <b>Simulated</b> use generated sensor data, not real hardware. Real devices post readings to <code>/api/bins/ingest</code> and switch the bin to live data.</p>}
      {!bins.length ? <Empty title="No smart bins yet" hint="Add a bin to start monitoring its fill level." /> : (<>
        <MapView height={360} directions={false} markers={bins.map((b) => ({ id: b._id, lat: b.location.lat, lng: b.location.lng, title: `${b.binId} · ${b.name || ''}`, subtitle: `${b.fillPercentage}% · ${b.status}`, color: color(b.fillPercentage), pulse: b.fillPercentage >= 80 }))} />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{bins.map((b) => (
          <div key={b._id} className={`card space-y-3 p-5 ${b.fillPercentage >= 80 ? 'border-amber-300 ring-2 ring-amber-100' : ''}`}>
            <div className="flex items-start justify-between"><div><p className="font-semibold">{b.binId}</p><p className="text-sm text-slate-500">{b.name || b.location.address}</p></div><div className="flex flex-col items-end gap-1"><Badge>{b.status}</Badge>{b.priority === 'High' && <Badge tone="High">High priority</Badge>}{b.isSimulated && <Badge tone="Scheduled">Simulated</Badge>}</div></div>
            <div><div className="mb-1 flex justify-between text-sm"><span className="text-slate-500">Fill level</span><b>{b.fillPercentage}%</b></div><div className="h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={b.fillPercentage} aria-valuemin="0" aria-valuemax="100"><div className="h-full rounded-full transition-all" style={{ width: `${b.fillPercentage}%`, background: color(b.fillPercentage) }} /></div></div>
            <p className="text-xs text-slate-400">Updated {fmtDateTime(b.lastUpdated)}</p>
            <div className="flex flex-wrap items-center gap-2">
              {b.assignedCollector ? <span className="text-sm">Collector: <b>{b.assignedCollector.name}</b></span> : b.fillPercentage >= 80 && (
                <select aria-label={`Assign collector to ${b.binId}`} className="input w-auto py-1.5 text-xs" defaultValue="" onChange={(e) => e.target.value && run(() => api.post(`/bins/${b._id}/assign`, { collectorId: e.target.value }), 'Collector assigned')}><option value="">Assign collector…</option>{col.data?.collectors.filter((c) => c.isActive).map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}</select>)}
              <button className="btn-ghost btn-sm ml-auto" onClick={() => run(() => api.post(`/bins/${b._id}/empty`), `${b.binId} emptied`)}><RefreshCw className="h-3 w-3" />Mark emptied</button></div>
          </div>))}</div></>)}
      <Modal open={adding} onClose={() => setAdding(false)} title="Add smart bin">
        <form onSubmit={add} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2"><div><label className="label" htmlFor="bid">Bin ID</label><input id="bid" className="input" required placeholder="BIN-010" value={f.binId} onChange={(e) => setF({ ...f, binId: e.target.value })} /></div><div><label className="label" htmlFor="bn">Location name</label><input id="bn" className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
            <div><label className="label" htmlFor="bla">Latitude</label><input id="bla" type="number" step="any" min="-90" max="90" className="input" required value={f.lat} onChange={(e) => setF({ ...f, lat: e.target.value })} /></div><div><label className="label" htmlFor="blo">Longitude</label><input id="blo" type="number" step="any" min="-180" max="180" className="input" required value={f.lng} onChange={(e) => setF({ ...f, lng: e.target.value })} /></div></div>
          <div><label className="label" htmlFor="bf">Starting fill %</label><input id="bf" type="number" min="0" max="100" className="input" value={f.fillPercentage} onChange={(e) => setF({ ...f, fillPercentage: e.target.value })} /></div>
          <button className="btn-primary w-full"><UserPlus className="hidden" />Add bin</button></form></Modal>
    </div>
  );
}
