import { createContext, useContext, useEffect, useState } from 'react';
import api from '../services/api';
const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(!!localStorage.getItem('eco_token'));
  useEffect(() => {
    if (!localStorage.getItem('eco_token')) return;
    api.get('/auth/me').then((r) => setUser(r.data.user)).catch(() => localStorage.removeItem('eco_token')).finally(() => setLoading(false));
  }, []);
  const authenticate = async (path, body) => { const { data } = await api.post(path, body); localStorage.setItem('eco_token', data.token); setUser(data.user); return data.user; };
  const value = {
    user, loading, setUser,
    login: (b) => authenticate('/auth/login', b), register: (b) => authenticate('/auth/register', b),
    logout: () => { localStorage.removeItem('eco_token'); setUser(null); },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
