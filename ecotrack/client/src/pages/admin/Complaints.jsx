import { useState } from 'react';
import { useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Eye, Check, X, UserPlus, Search } from 'lucide-react';
import useFetch from '../../hooks/useFetch';
import useCursorList from '../../hooks/useCursorList';
import api, { errMsg } from '../../services/api';
import { Spinner, ErrorBox, Empty, PageHeader, Badge, Modal } from '../../components/ui';
import EvidencePanel from '../../components/EvidencePanel';
import { CATEGORIES, fmtDateTime } from '../../utils/format';

function Review({ id, onClose, onChanged }) {
  const { data, loading, error, reload } = useFetch(`/reports/${id}`); const col = useFetch('/admin/collectors');
  const [reason, setReason] = useState(''); const [priority, setPriority] = useState(''); const [collectorId, setCollectorId] = useState(''); const [busy, setBusy] = useState(false);
  const act = async (fn, msg) => { setBusy(true); try { await fn(); toast.success(msg); reload(); onChanged(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); } };
  if (loading) return <Spinner />; if (error) return <ErrorBox message={error} />;
  const r = data.report; const reviewable = ['Pending', 'Under Review', 'Approved', 'Assigned'].includes(r.status) && r.taskStatus !== 'In Progress';
  const review = (decision) => act(() => api.patch(`/admin/reports/${id}/review`, { decision, reason, priority: priority || undefined }), decision === 'approve' ? 'Complaint approved' : decision === 'reject' ? 'Complaint rejected' : 'Marked under review');
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2"><Badge>{r.status}</Badge><Badge>{r.priority}</Badge><span className="text-sm text-slate-500">{r.category} · by {r.citizen?.name}{r.citizen?.phone && ` (${r.citizen.phone})`}</span></div>
      <p className="text-sm">{r.description}</p>
      <EvidencePanel title="Original evidence" photo={r.photo} capture={r.capture} submittedAt={r.createdAt} />
      {r.completion?.photo && <EvidencePanel title="Collection proof" photo={r.completion.photo} capture={r.completion.capture} submittedAt={r.completion.completedAt} />}
      {r.ai?.mode && <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">{r.ai.mode === 'demo' ? 'Demo-mode sample (not a real prediction)' : 'AI prediction'}: {r.ai.category}. {r.ai.userConfirmed ? 'Citizen confirmed.' : 'Citizen corrected it.'}</p>}
      {r.assignedCollector && <p className="text-sm">Collector: <b>{r.assignedCollector.name}</b> ({r.taskStatus})</p>}
      {reviewable && (
        <div className="card space-y-3 bg-slate-50 p-4">
          {['Pending', 'Under Review'].includes(r.status) && (<>
            <div className="grid gap-3 sm:grid-cols-2"><div><label className="label" htmlFor="pr">Priority</label><select id="pr" className="input" value={priority || r.priority} onChange={(e) => setPriority(e.target.value)}>{['Low', 'Medium', 'High'].map((p) => <option key={p}>{p}</option>)}</select></div>
              <div><label className="label" htmlFor="rs">Reason (required to reject)</label><input id="rs" className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></div></div>
            <div className="flex flex-wrap gap-2"><button className="btn-primary" disabled={busy} onClick={() => review('approve')}><Check className="h-4 w-4" />Verify and approve</button>
              {r.status === 'Pending' && <button className="btn-ghost" disabled={busy} onClick={() => review('review')}>Mark under review</button>}
              <button className="btn-danger" disabled={busy || !reason.trim()} onClick={() => review('reject')}><X className="h-4 w-4" />Reject</button></div></>)}
          {['Approved', 'Assigned'].includes(r.status) && (
            <div className="flex flex-wrap items-end gap-2"><div className="min-w-48 flex-1"><label className="label" htmlFor="co">{r.status === 'Assigned' ? 'Reassign collector' : 'Assign collector'}</label>
              <select id="co" className="input" value={collectorId} onChange={(e) => setCollectorId(e.target.value)}><option value="">Select collector…</option>{col.data?.collectors.filter((c) => c.isActive).map((c) => <option key={c._id} value={c._id}>{c.name} · {c.openTasks} open{c.profile?.zone ? ` · ${c.profile.zone}` : ''}</option>)}</select></div>
              <button className="btn-primary" disabled={busy || !collectorId} onClick={() => act(() => api.patch(`/admin/reports/${id}/assign`, { collectorId }), 'Collector assigned')}><UserPlus className="h-4 w-4" />Assign</button></div>)}
        </div>)}
    </div>
  );
}

export default function AdminComplaints({ preset }) {
  const { id: routeId } = useParams();
  const [f, setF] = useState({ status: preset?.status || '', category: '', priority: '', q: '' }); const [open, setOpen] = useState(routeId || null);
  const params = { ...f, ...(preset?.unassigned && { unassigned: true }) };
  Object.keys(params).forEach((k) => params[k] === '' && delete params[k]);
  const { items: reports, loading, loadingMore, error, hasMore, loadMore, reload } = useCursorList('/admin/reports', params, 'reports');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="page">
      <PageHeader title={preset ? 'Assign collectors' : 'Manage complaints'} subtitle={preset ? 'Approved complaints waiting for a collector.' : 'Verify evidence, approve or reject, then assign.'} />
      <div className="card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" /><input aria-label="Search by complaint ID" className="input pl-9" placeholder="Complaint ID" value={f.q} onChange={set('q')} /></div>
        {!preset && <select aria-label="Status" className="input" value={f.status} onChange={set('status')}><option value="">All statuses</option>{['Pending', 'Under Review', 'Approved', 'Assigned', 'In Progress', 'Pending Verification', 'Reopened', 'Completed', 'Rejected'].map((s) => <option key={s}>{s}</option>)}</select>}
        <select aria-label="Category" className="input" value={f.category} onChange={set('category')}><option value="">All categories</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
        <select aria-label="Priority" className="input" value={f.priority} onChange={set('priority')}><option value="">All priorities</option>{['High', 'Medium', 'Low'].map((c) => <option key={c}>{c}</option>)}</select>
      </div>
      {loading ? <Spinner /> : error ? <ErrorBox message={error} onRetry={reload} /> : !reports.length ? <Empty title="No complaints found" hint="Try clearing a filter." /> : (<>
        <div className="card overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-slate-100 text-xs text-slate-500"><tr>{['Complaint', 'Category', 'Citizen', 'Evidence', 'Priority', 'Status', 'Submitted', ''].map((h) => <th key={h} className="px-4 py-3 font-semibold">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">{reports.map((r) => (
            <tr key={r._id} className="hover:bg-slate-50/70"><td className="px-4 py-3 font-semibold">{r.complaintId}</td><td className="px-4 py-3">{r.category}</td><td className="px-4 py-3">{r.citizen?.name}</td>
              <td className="px-4 py-3"><Badge tone={r.capture.verified ? 'Normal' : 'Pending'}>{r.capture.verified ? 'Verified' : 'Unverified'}</Badge></td>
              <td className="px-4 py-3"><Badge>{r.priority}</Badge></td><td className="px-4 py-3"><Badge>{r.status}</Badge></td><td className="px-4 py-3 text-xs text-slate-500">{fmtDateTime(r.createdAt)}</td>
              <td className="px-4 py-3"><button className="btn-ghost btn-sm" onClick={() => setOpen(r._id)}><Eye className="h-3.5 w-3.5" />Review</button></td></tr>))}</tbody></table></div>
        {hasMore && <div className="mt-4 flex justify-center"><button className="btn-ghost" disabled={loadingMore} onClick={loadMore}>{loadingMore ? 'Loading…' : 'Load more'}</button></div>}
      </>)}
      <Modal open={!!open} onClose={() => setOpen(null)} title="Complaint review" wide>{open && <Review key={open} id={open} onClose={() => setOpen(null)} onChanged={reload} />}</Modal>
    </div>
  );
}
