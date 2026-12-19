import { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, Play, Check, Upload, Loader2, Phone } from 'lucide-react';
import toast from 'react-hot-toast';
import useFetch from '../../hooks/useFetch';
import api, { errMsg } from '../../services/api';
import { Spinner, ErrorBox, Badge } from '../../components/ui';
import EvidencePanel from '../../components/EvidencePanel';
import MapView from '../../components/MapView';
import LiveCapture from '../../components/LiveCapture';
import useLiveCapture, { appendCapture } from '../../hooks/useLiveCapture';

export default function TaskDetails() {
  const { id } = useParams(); const { data, loading, error, reload } = useFetch(`/reports/${id}`);
  const cap = useLiveCapture(); const [notes, setNotes] = useState(''); const [busy, setBusy] = useState(false);
  if (loading) return <Spinner />; if (error) return <ErrorBox message={error} onRetry={reload} />;
  const r = data.report;
  const move = async (taskStatus) => { setBusy(true); try { await api.patch(`/collector/tasks/${id}/status`, { taskStatus }); toast.success(`Task ${taskStatus.toLowerCase()}`); reload(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); } };
  const complete = async (e) => {
    e.preventDefault(); if (!cap.capture) return toast.error('Take a completion photo first'); setBusy(true);
    try { const fd = new FormData(); appendCapture(fd, cap.capture); fd.append('notes', notes); await api.post(`/collector/tasks/${id}/complete`, fd); toast.success('Collection completed'); cap.reset(); reload(); }
    catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  return (
    <div className="page">
      <Link to="/collector/tasks" className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-navy"><ArrowLeft className="h-4 w-4" />Tasks</Link>
      <div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-bold">{r.complaintId}</h1><Badge>{r.taskStatus || r.status}</Badge><Badge>{r.priority}</Badge></div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <EvidencePanel title="Reported evidence" photo={r.photo} capture={r.capture} submittedAt={r.createdAt} />
          {r.completion?.photo && <EvidencePanel title="Your completion proof" photo={r.completion.photo} capture={r.completion.capture} submittedAt={r.completion.completedAt} />}
        </div>
        <div className="space-y-6">
          <div className="card space-y-2 p-5 text-sm"><p><span className="text-slate-500">Category:</span> <b>{r.category}</b></p><p>{r.description}</p>
            <p className="flex items-center gap-2"><Phone className="h-4 w-4 text-slate-400" />{r.citizen?.name}{r.citizen?.phone && ` · ${r.citizen.phone}`}</p></div>
          {r.capture.lat != null && <MapView height={260} markers={[{ id: r._id, lat: r.capture.lat, lng: r.capture.lng, title: r.complaintId, subtitle: r.capture.address }]} />}
          {r.taskStatus === 'Assigned' && <div className="flex gap-2"><button className="btn-primary" disabled={busy} onClick={() => move('Accepted')}><Check className="h-4 w-4" />Accept task</button><button className="btn-ghost" disabled={busy} onClick={() => move('In Progress')}><Play className="h-4 w-4" />Start now</button></div>}
          {r.taskStatus === 'Accepted' && <button className="btn-primary" disabled={busy} onClick={() => move('In Progress')}><Play className="h-4 w-4" />Start collection</button>}
          {r.taskStatus === 'In Progress' && (
            <form onSubmit={complete} className="card space-y-4 p-5"><h2 className="font-semibold">Upload completion proof</h2>
              <LiveCapture cap={cap} label="Capture proof photo" />
              <div><label className="label" htmlFor="notes">Notes (optional)</label><textarea id="notes" className="input" maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
              <button className="btn-primary" disabled={busy || !cap.capture}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}Mark as completed</button></form>)}
        </div>
      </div>
    </div>
  );
}
