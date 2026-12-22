import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import useFetch from '../../hooks/useFetch';
import useCursorList from '../../hooks/useCursorList';
import { useRealtime } from '../../context/NotificationContext';
import api, { errMsg } from '../../services/api';
import { Spinner, ErrorBox, Empty, PageHeader, Badge, Modal } from '../../components/ui';
import ViewportMap from '../../components/ViewportMap';
import { fmtDateTime } from '../../utils/format';

export default function Incidents() {
  const [status, setStatus] = useState('');
  const [slaState, setSlaState] = useState('');
  const params = {};
  if (status) params.status = status;
  if (slaState) params.slaState = slaState;

  const { items: incidents, loading, loadingMore, error, hasMore, loadMore, reload } = useCursorList('/admin/incidents', params, 'incidents');
  const { data: colData } = useFetch('/admin/collectors');
  const { socket } = useRealtime();
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!socket) return;
    const onUpdate = () => reload();
    socket.on('incident:update', onUpdate);
    socket.on('sla:escalated', onUpdate);
    return () => {
      socket.off('incident:update', onUpdate);
      socket.off('sla:escalated', onUpdate);
    };
  }, [socket, reload]);

  const act = async (fn) => {
    setBusy(true);
    try {
      await fn();
      reload();
      setSelected(null);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;

  const collectors = colData?.collectors || [];

  return (
    <div className="page">
      <PageHeader title="Incidents" subtitle="Clustered waste incidents with SLA tracking and assignment.">
        <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
          <option value="">All statuses</option>
          {['Pending', 'Under Review', 'Approved', 'Assigned', 'In Progress', 'Pending Verification', 'Reopened', 'Completed', 'Rejected'].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select className="input w-auto" value={slaState} onChange={(e) => setSlaState(e.target.value)} aria-label="Filter by SLA state">
          <option value="">All SLA</option>
          <option value="ok">SLA OK</option>
          <option value="warning">SLA Warning</option>
          <option value="breached">SLA Breached</option>
        </select>
      </PageHeader>

      <ViewportMap endpoint="/map/incidents" params={params} height={300} />

      {!incidents.length ? (
        <Empty title="No incidents found" hint="Try adjusting the status or SLA filter." />
      ) : (<>
        <div className="grid gap-3 md:grid-cols-2">
          {incidents.map((inc) => (
            <div key={inc._id} className="card flex flex-col gap-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-navy">{inc.code}</p>
                <div className="flex gap-1.5">
                  <Badge>{inc.status}</Badge>
                  <Badge>{inc.priority}</Badge>
                </div>
              </div>
              <p className="text-sm text-slate-600">{inc.category} · {inc.reportCount} report(s) · Score {inc.priorityScore}</p>
              <p className="text-xs text-slate-400">
                {inc.address || 'No address'} · SLA: <span className="font-medium uppercase">{inc.sla?.state || 'ok'}</span>
                {inc.sla?.dueAt && ` (due ${fmtDateTime(inc.sla.dueAt)})`}
              </p>
              <div className="mt-auto flex flex-wrap gap-2 pt-2">
                {['Pending', 'Under Review'].includes(inc.status) && (
                  <button className="btn-primary btn-sm" disabled={busy} onClick={() => act(() => api.patch(`/admin/incidents/${inc._id}/review`, { decision: 'approve' }).then(() => toast.success('Approved')))}>
                    Approve
                  </button>
                )}
                <button className="btn-ghost btn-sm" onClick={() => setSelected(inc)}>Manage</button>
              </div>
            </div>
          ))}
        </div>
        {hasMore && <div className="mt-4 flex justify-center"><button className="btn-ghost" disabled={loadingMore} onClick={loadMore}>{loadingMore ? 'Loading…' : 'Load more'}</button></div>}
      </>)}

      <Modal open={!!selected} onClose={() => setSelected(null)} title={selected ? `Manage ${selected.code}` : ''}>
        {selected && (
          <div className="space-y-4 text-sm">
            <p className="text-slate-600">{selected.category} · {selected.reportCount} report(s) · Current status: <b>{selected.status}</b></p>
            {['Approved', 'Assigned', 'Reopened'].includes(selected.status) && selected.taskStatus !== 'In Progress' && (
              <div>
                <label className="label" htmlFor="assign-col">Assign collector</label>
                <select
                  id="assign-col"
                  className="input"
                  defaultValue={selected.assignedCollector?._id || ''}
                  disabled={busy}
                  onChange={(e) => e.target.value && act(() => api.patch(`/admin/incidents/${selected._id}/assign`, { collectorId: e.target.value }).then(() => toast.success('Collector assigned')))}
                >
                  <option value="">Select collector…</option>
                  {collectors.map((c) => <option key={c._id} value={c._id}>{c.name} ({c.openTasks} open)</option>)}
                </select>
              </div>
            )}
            {['Pending', 'Under Review'].includes(selected.status) && (
              <div className="flex gap-2">
                <button className="btn-primary btn-sm" disabled={busy} onClick={() => act(() => api.patch(`/admin/incidents/${selected._id}/review`, { decision: 'approve' }).then(() => toast.success('Approved')))}>Approve</button>
                <button className="btn-ghost btn-sm text-red-600" disabled={busy} onClick={() => act(() => api.patch(`/admin/incidents/${selected._id}/review`, { decision: 'reject', reason: 'Rejected by admin' }).then(() => toast.success('Rejected')))}>Reject</button>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
