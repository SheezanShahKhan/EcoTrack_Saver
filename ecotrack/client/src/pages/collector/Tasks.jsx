import { Link } from 'react-router-dom';
import { MapPin, Navigation } from 'lucide-react';
import useCursorList from '../../hooks/useCursorList';
import { Spinner, ErrorBox, Empty, PageHeader, Badge } from '../../components/ui';
import { fmtDate, fmtDateTime, directionsUrl } from '../../utils/format';

export function TaskList({ completed }) {
  const { items: tasks, loading, loadingMore, error, hasMore, loadMore, reload } = useCursorList('/collector/tasks', { scope: completed ? 'completed' : 'active' }, 'tasks');
  if (loading) return <Spinner />; if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!tasks.length) return <Empty title={completed ? 'No completed tasks yet' : 'No active tasks'} hint={completed ? 'Finished collections with proof will be listed here.' : 'When an administrator assigns you a complaint it will show up here.'} />;
  return (<>
    <div className="grid gap-3 md:grid-cols-2">{tasks.map((t) => (
      <div key={t._id} className="card flex gap-4 p-3"><img src={t.photo.url} alt="" className="h-24 w-24 rounded-xl object-cover" />
        <div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><p className="font-semibold">{t.complaintId}</p><Badge>{t.taskStatus}</Badge></div>
          <p className="text-sm text-slate-500">{t.category} · <Badge tone={t.priority}>{t.priority}</Badge></p>
          <p className="mt-1 flex items-start gap-1 text-xs text-slate-500"><MapPin className="mt-0.5 h-3 w-3 shrink-0" /><span className="line-clamp-2">{t.capture.address || (t.capture.lat != null ? `${t.capture.lat.toFixed(5)}, ${t.capture.lng.toFixed(5)}` : 'No location')}</span></p>
          <p className="text-xs text-slate-400">{completed ? `Completed ${fmtDateTime(t.completion?.completedAt)}` : `Assigned ${fmtDate(t.updatedAt)}`}</p>
          <div className="mt-2 flex gap-2"><Link to={`/collector/tasks/${t._id}`} className="btn-primary btn-sm">{completed ? 'View proof' : 'Open task'}</Link>
            {!completed && t.capture.lat != null && <a href={directionsUrl(t.capture.lat, t.capture.lng)} target="_blank" rel="noreferrer" className="btn-ghost btn-sm"><Navigation className="h-3 w-3" />Directions</a>}</div></div>
      </div>))}</div>
    {hasMore && <div className="mt-4 flex justify-center"><button className="btn-ghost" disabled={loadingMore} onClick={loadMore}>{loadingMore ? 'Loading…' : 'Load more'}</button></div>}
  </>);
}
export const AssignedTasks = () => (<div className="page"><PageHeader title="Assigned tasks" subtitle="Accept a task, start it, then upload live proof when done." /><TaskList /></div>);
export const CompletedTasks = () => (<div className="page"><PageHeader title="Completed tasks" /><TaskList completed /></div>);
