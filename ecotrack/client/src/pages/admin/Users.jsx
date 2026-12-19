import { useState } from 'react';
import toast from 'react-hot-toast';
import { Search } from 'lucide-react';
import useFetch from '../../hooks/useFetch';
import api, { errMsg } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { Spinner, ErrorBox, Empty, PageHeader, Badge } from '../../components/ui';
import { fmtDate } from '../../utils/format';

export default function Users() {
  const { user: me } = useAuth(); const [role, setRole] = useState(''); const [q, setQ] = useState('');
  const { data, loading, error, reload } = useFetch('/admin/users', { role: role || undefined, q: q || undefined });
  const toggle = async (u) => { try { await api.patch(`/admin/users/${u._id}/active`, { isActive: !u.isActive }); toast.success(u.isActive ? 'Account deactivated' : 'Account activated'); reload(); } catch (e) { toast.error(errMsg(e)); } };
  return (
    <div className="page"><PageHeader title="Manage users" subtitle="Citizens, collectors and administrators." />
      <div className="card grid gap-3 p-4 sm:grid-cols-2"><div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" /><input aria-label="Search users" className="input pl-9" placeholder="Name or email" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <select aria-label="Role" className="input" value={role} onChange={(e) => setRole(e.target.value)}><option value="">All roles</option><option value="citizen">Citizens</option><option value="collector">Collectors</option><option value="admin">Admins</option></select></div>
      {loading ? <Spinner /> : error ? <ErrorBox message={error} onRetry={reload} /> : !data.users.length ? <Empty title="No users found" /> : (
        <div className="card overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm"><thead className="border-b border-slate-100 text-xs text-slate-500"><tr>{['Name', 'Email', 'Role', 'Joined', 'Status', ''].map((h) => <th key={h} className="px-4 py-3 font-semibold">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">{data.users.map((u) => (<tr key={u._id}><td className="px-4 py-3 font-semibold">{u.name}</td><td className="px-4 py-3">{u.email}</td><td className="px-4 py-3 capitalize">{u.role}</td><td className="px-4 py-3 text-xs text-slate-500">{fmtDate(u.createdAt)}</td>
            <td className="px-4 py-3"><Badge tone={u.isActive ? 'Normal' : 'Cancelled'}>{u.isActive ? 'Active' : 'Deactivated'}</Badge></td>
            <td className="px-4 py-3">{u._id !== me._id && <button className="btn-ghost btn-sm" onClick={() => toggle(u)}>{u.isActive ? 'Deactivate' : 'Activate'}</button>}</td></tr>))}</tbody></table></div>)}
    </div>
  );
}
