import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Recycle, Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { errMsg } from '../../services/api';

export default function Auth({ mode }) {
  const isLogin = mode === 'login';
  const { login, register } = useAuth(); const nav = useNavigate(); const loc = useLocation();
  const [f, setF] = useState({ name: '', email: '', password: '', phone: '' });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const u = await (isLogin ? login({ email: f.email, password: f.password }) : register(f));
      toast.success(isLogin ? 'Welcome back' : 'Account created');
      const from = loc.state?.from; nav(from && from.startsWith(`/${u.role}`) ? from : `/${u.role}`, { replace: true });
    } catch (e2) { setErr(errMsg(e2)); } finally { setBusy(false); }
  };
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-eco-light via-slate-50 to-cyan-50 p-4">
      <form onSubmit={submit} className="glass w-full max-w-md space-y-4 rounded-3xl p-7">
        <Link to="/" className="flex items-center gap-2 text-lg font-bold text-navy"><Recycle className="h-6 w-6 text-eco" />EcoTrack</Link>
        <div><h1 className="text-2xl font-bold">{isLogin ? 'Log in' : 'Create your account'}</h1><p className="text-sm text-slate-500">{isLogin ? 'Citizens, collectors and administrators sign in here.' : 'Citizen accounts only. Collectors are added by an administrator.'}</p></div>
        {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</p>}
        {!isLogin && <div><label className="label" htmlFor="name">Full name</label><input id="name" className="input" required minLength={2} value={f.name} onChange={set('name')} autoComplete="name" /></div>}
        <div><label className="label" htmlFor="email">Email</label><input id="email" type="email" className="input" required value={f.email} onChange={set('email')} autoComplete="email" /></div>
        {!isLogin && <div><label className="label" htmlFor="phone">Phone (optional)</label><input id="phone" className="input" value={f.phone} onChange={set('phone')} autoComplete="tel" /></div>}
        <div><label className="label" htmlFor="pw">Password</label><input id="pw" type="password" className="input" required minLength={isLogin ? 1 : 8} value={f.password} onChange={set('password')} autoComplete={isLogin ? 'current-password' : 'new-password'} />{!isLogin && <p className="mt-1 text-xs text-slate-400">At least 8 characters.</p>}</div>
        <button className="btn-primary w-full" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{isLogin ? 'Log in' : 'Create account'}</button>
        <p className="text-center text-sm text-slate-500">{isLogin ? <>New here? <Link className="font-semibold text-eco" to="/register">Create an account</Link></> : <>Already registered? <Link className="font-semibold text-eco" to="/login">Log in</Link></>}</p>
      </form>
    </div>
  );
}
