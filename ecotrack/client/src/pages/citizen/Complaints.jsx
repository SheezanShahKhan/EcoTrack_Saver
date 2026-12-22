import { useState } from 'react';
import { Link } from 'react-router-dom';
import useCursorList from '../../hooks/useCursorList';
import { Spinner, ErrorBox, Empty, PageHeader, Badge } from '../../components/ui';
import { fmtDateTime } from '../../utils/format';
export default function MyComplaints() {
  const [f, setF] = useState('');
  const { items: list, loading, loadingMore, error, hasMore, loadMore, reload } = useCursorList('/reports/mine', f ? { status: f } : {}, 'reports');
  if (loading) return <Spinner />; if (error) return <ErrorBox message={error} onRetry={reload} />;
  return (
    <div className="page">
      <PageHeader title="My complaints" subtitle="Select a complaint to track it step by step.">
        <select className="input w-auto" value={f} onChange={(e) => setF(e.target.value)} aria-label="Filter by status"><option value="">All statuses</option>{['Pending', 'Under Review', 'Approved', 'Assigned', 'In Progress', 'Pending Verification', 'Reopened', 'Completed', 'Rejected'].map((s) => <option key={s}>{s}</option>)}</select>
        <Link to="/citizen/report" className="btn-primary">New report</Link></PageHeader>
      {!list.length ? <Empty title="Nothing here" hint={f ? 'No complaints match this status.' : 'Your submitted complaints will appear here.'} action={!f && { to: '/citizen/report', label: 'Report waste' }} /> : (<>
        <div className="grid gap-3 md:grid-cols-2">{list.map((r) => (
          <Link key={r._id} to={`/citizen/complaints/${r._id}`} className="card flex gap-4 p-3 transition hover:border-eco/50">
            <img src={r.photo.url} alt="" className="h-24 w-24 rounded-xl object-cover" />
            <div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><p className="font-semibold">{r.complaintId}</p><Badge>{r.status}</Badge></div>
              <p className="text-sm text-slate-500">{r.category}</p><p className="mt-1 line-clamp-2 text-sm">{r.description}</p><p className="mt-1 text-xs text-slate-400">{fmtDateTime(r.createdAt)}</p></div>
          </Link>))}</div>
        {hasMore && <div className="mt-4 flex justify-center"><button className="btn-ghost" disabled={loadingMore} onClick={loadMore}>{loadingMore ? 'Loading…' : 'Load more'}</button></div>}
      </>)}
    </div>
  );
}
