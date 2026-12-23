import { useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, Check, X, Sparkles, FlaskConical } from 'lucide-react';
import useFetch from '../../hooks/useFetch';
import { useAuth } from '../../context/AuthContext';
import { useRealtime } from '../../context/NotificationContext';
import { Spinner, ErrorBox, Badge } from '../../components/ui';
import EvidencePanel from '../../components/EvidencePanel';
import VerificationPanel from '../../components/VerificationPanel';
import MapView from '../../components/MapView';
import { STEPS, fmtDateTime } from '../../utils/format';

export default function ComplaintDetail() {
  const { id } = useParams(); const { user } = useAuth(); const { socket } = useRealtime();
  const { data, loading, error, reload } = useFetch(`/reports/${id}`);
  useEffect(() => {
    if (!socket) return;
    const onUpdate = (p) => { if (!p?.id || p.id === id) reload(); };
    socket.on('report:update', onUpdate);
    return () => socket.off('report:update', onUpdate);
  }, [socket, id, reload]);
  if (loading) return <Spinner />; if (error) return <ErrorBox message={error} onRetry={reload} />;
  const r = data.report; const rejected = r.status === 'Rejected'; const idx = STEPS.indexOf(r.status);
  return (
    <div className="page">
      <Link to={`/${user.role}/complaints`} className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-navy"><ArrowLeft className="h-4 w-4" />Back</Link>
      <div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-bold">{r.complaintId}</h1><Badge>{r.status}</Badge><Badge>{r.priority}</Badge></div>
      {user.role === 'citizen' && r.status === 'Pending Verification' && <VerificationPanel report={r} onDone={reload} />}
      <div className="card p-5">
        {rejected ? <p className="flex items-start gap-2 text-sm text-red-700"><X className="mt-0.5 h-4 w-4" /><span><b>Rejected.</b> {r.rejectionReason}</span></p> : (
          <ol className="grid gap-3 sm:grid-cols-6">{STEPS.map((s, i) => (
            <li key={s} className="flex items-center gap-2 sm:flex-col sm:text-center">
              <span className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold ${i <= idx ? 'bg-eco text-white' : 'bg-slate-100 text-slate-400'}`}>{i < idx ? <Check className="h-4 w-4" /> : i + 1}</span>
              <span className={`text-xs font-medium ${i <= idx ? 'text-navy' : 'text-slate-400'}`}>{s}</span></li>))}</ol>)}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <EvidencePanel title="Evidence photo" photo={r.photo} capture={r.capture} submittedAt={r.createdAt} />
          {r.completion?.photo && <EvidencePanel title="Collection proof" photo={r.completion.photo} capture={r.completion.capture} submittedAt={r.completion.completedAt} />}
        </div>
        <div className="space-y-6">
          <div className="card space-y-3 p-5 text-sm">
            <div className="flex justify-between"><span className="text-slate-500">Category</span><b>{r.category}</b></div>
            <div><p className="text-slate-500">Description</p><p className="mt-1">{r.description}</p></div>
            <div className="flex justify-between"><span className="text-slate-500">Collector</span><b>{r.assignedCollector?.name || 'Not assigned yet'}</b></div>
            {r.ai?.mode && <p className="flex items-start gap-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">{r.ai.mode === 'demo' ? <FlaskConical className="h-4 w-4 shrink-0 text-violet-600" /> : <Sparkles className="h-4 w-4 shrink-0 text-eco" />}
              <span>{r.ai.mode === 'demo' ? 'Demo-mode sample (not a real AI prediction)' : 'AI prediction'}: {r.ai.category}{r.ai.confidence != null && ` (${Math.round(r.ai.confidence * 100)}%)`}. {r.ai.userConfirmed ? 'Confirmed by the citizen.' : 'Corrected by the citizen.'}</span></p>}
          </div>
          {r.capture.lat != null && <MapView height={240} markers={[{ id: r._id, lat: r.capture.lat, lng: r.capture.lng, title: r.complaintId, subtitle: r.capture.address }]} />}
          <div className="card p-5"><h3 className="mb-3 font-semibold">History</h3>
            <ul className="space-y-3 border-l-2 border-slate-100 pl-4">{[...r.statusHistory].reverse().map((h, i) => (
              <li key={i} className="relative text-sm"><span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-eco" /><p className="font-medium">{h.status}{h.note && <span className="font-normal text-slate-500"> · {h.note}</span>}</p><p className="text-xs text-slate-400">{fmtDateTime(h.at)}{h.by?.name && ` · ${h.by.name}`}</p></li>))}</ul></div>
        </div>
      </div>
    </div>
  );
}
