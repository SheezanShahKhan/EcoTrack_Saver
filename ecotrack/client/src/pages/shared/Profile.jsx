import { useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import api, { errMsg, setAccessToken } from '../../services/api';
import { PageHeader, Badge } from '../../components/ui';
export default function Profile() {
  const { user, setUser } = useAuth();
  const [f, setF] = useState({ name: user.name, phone: user.phone || '', address: user.address || '', password: '', currentPassword: '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      const body = { ...f };
      if (!body.password) { delete body.password; delete body.currentPassword; }
      const { data } = await api.patch('/auth/profile', body);
      if (data.token) setAccessToken(data.token);
      setUser(data.user); setF({ ...f, password: '', currentPassword: '' }); toast.success('Profile saved');
    }
    catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  return (
    <div className="page max-w-xl">
      <PageHeader title="Profile" subtitle={user.email}><Badge tone="Normal">{user.role}</Badge></PageHeader>
      <form onSubmit={save} className="card space-y-4 p-6">
        <div><label className="label" htmlFor="n">Name</label><input id="n" className="input" value={f.name} onChange={set('name')} required minLength={2} /></div>
        <div><label className="label" htmlFor="p">Phone</label><input id="p" className="input" value={f.phone} onChange={set('phone')} /></div>
        <div><label className="label" htmlFor="a">Address</label><input id="a" className="input" value={f.address} onChange={set('address')} /></div>
        <div><label className="label" htmlFor="pw">New password (leave blank to keep)</label><input id="pw" type="password" className="input" minLength={8} value={f.password} onChange={set('password')} autoComplete="new-password" /></div>
        {f.password && <div><label className="label" htmlFor="cpw">Current password</label><input id="cpw" type="password" className="input" value={f.currentPassword} onChange={set('currentPassword')} required autoComplete="current-password" /></div>}
        <button className="btn-primary" disabled={busy}>Save changes</button>
      </form>
    </div>
  );
}
