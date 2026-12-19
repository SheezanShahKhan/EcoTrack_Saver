import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import useFetch from '../../hooks/useFetch';
import api, { errMsg } from '../../services/api';
import { useRealtime } from '../../context/NotificationContext';
import { Spinner, ErrorBox, Empty, PageHeader } from '../../components/ui';
import { fmtDateTime } from '../../utils/format';

export default function Notifications() {
  const { data, loading, error, reload, setData } = useFetch('/notifications');
  const { socket, setUnread } = useRealtime();
  useEffect(() => { if (!socket) return; const h = (n) => setData((d) => d && { ...d, notifications: [n, ...d.notifications] }); socket.on('notification', h); return () => socket.off('notification', h); }, [socket]); // eslint-disable-line
  const readAll = async () => { try { await api.patch('/notifications/read-all'); setUnread(0); reload(); } catch (e) { toast.error(errMsg(e)); } };
  const readOne = async (n) => { if (n.read) return; await api.patch(`/notifications/${n._id}/read`).catch(() => {}); setUnread((u) => Math.max(0, u - 1)); setData((d) => ({ ...d, notifications: d.notifications.map((x) => (x._id === n._id ? { ...x, read: true } : x)) })); };
  return (
    <div className="page">
      <PageHeader title="Notifications" subtitle="Updates arrive here in real time."><button className="btn-ghost" onClick={readAll}><CheckCheck className="h-4 w-4" />Mark all read</button></PageHeader>
      {loading ? <Spinner /> : error ? <ErrorBox message={error} onRetry={reload} /> : !data.notifications.length ? <Empty title="You're all caught up" hint="Status changes on complaints and tasks will show up here." /> : (
        <ul className="space-y-2">{data.notifications.map((n) => (
          <li key={n._id} className={`card flex items-start gap-3 p-4 ${n.read ? '' : 'border-eco/40 bg-eco-light/40'}`}>
            <Bell className={`mt-0.5 h-4 w-4 ${n.read ? 'text-slate-300' : 'text-eco'}`} />
            <div className="min-w-0 flex-1"><p className="font-semibold">{n.title}</p><p className="text-sm text-slate-600">{n.message}</p><p className="mt-1 text-xs text-slate-400">{fmtDateTime(n.createdAt)}</p></div>
            {n.link && <Link to={n.link} onClick={() => readOne(n)} className="btn-ghost btn-sm">Open</Link>}
            {!n.read && <button className="btn-ghost btn-sm" onClick={() => readOne(n)}>Read</button>}
          </li>))}</ul>)}
    </div>
  );
}
