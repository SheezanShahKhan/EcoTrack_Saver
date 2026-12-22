import { createContext, useContext, useEffect, useState } from 'react';
import api, { setAccessToken } from '../services/api';
import { wipeUser, wipeAll } from '../utils/offlineDb';
const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);
const cacheUser = (u) => ({ _id: u._id, name: u.name, email: u.email, role: u.role });
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(() => localStorage.getItem('eco_session') === '1');
  useEffect(() => {
    localStorage.removeItem('eco_token');
    const onLogout = () => { wipeAll(); setUser(null); };
    window.addEventListener('eco:logout', onLogout);
    if (localStorage.getItem('eco_session') === '1') {
      api.post('/auth/refresh')
        .then(({ data }) => {
          setAccessToken(data.token);
          localStorage.setItem('eco_user', JSON.stringify(cacheUser(data.user)));
          setUser(data.user);
        })
        .catch((err) => {
          if (!err.response) {
            try { const cached = JSON.parse(localStorage.getItem('eco_user')); if (cached) setUser(cached); } catch {}
          } else {
            setAccessToken(null);
            localStorage.removeItem('eco_session');
            localStorage.removeItem('eco_user');
          }
        })
        .finally(() => setLoading(false));
    }
    return () => window.removeEventListener('eco:logout', onLogout);
  }, []);
  const authenticate = async (path, body) => {
    const { data } = await api.post(path, body);
    setAccessToken(data.token);
    localStorage.setItem('eco_session', '1');
    localStorage.setItem('eco_user', JSON.stringify(cacheUser(data.user)));
    setUser(data.user);
    return data.user;
  };
  const value = {
    user, loading, setUser,
    login: (b) => authenticate('/auth/login', b), register: (b) => authenticate('/auth/register', b),
    logout: () => {
      api.post('/auth/logout').catch(() => {});
      wipeUser(user?._id);
      setAccessToken(null);
      localStorage.removeItem('eco_session');
      localStorage.removeItem('eco_user');
      setUser(null);
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
