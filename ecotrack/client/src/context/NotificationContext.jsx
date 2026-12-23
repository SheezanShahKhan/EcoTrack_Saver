import { createContext, useContext, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import toast from 'react-hot-toast';
import api, { API_URL, getAccessToken, refreshAccessToken } from '../services/api';
import { useAuth } from './AuthContext';
const Ctx = createContext({ socket: null, unread: 0, setUnread: () => {} });
export const useRealtime = () => useContext(Ctx);
export function NotificationProvider({ children }) {
  const { user } = useAuth();
  const [socket, setSocket] = useState(null);
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!user) { setSocket(null); setUnread(0); return; }
    api.get('/notifications').then((r) => setUnread(r.data.unread)).catch(() => {});
    const s = io(API_URL, { withCredentials: true, auth: (cb) => cb({ token: getAccessToken() }) });
    let lastRefreshAt = 0;
    s.on('connect_error', (err) => {
      if (err.message === 'Unauthorized' && Date.now() - lastRefreshAt > 10000) {
        lastRefreshAt = Date.now();
        refreshAccessToken().then(() => s.connect()).catch(() => {});
      }
    });
    s.on('notification', (n) => { setUnread((u) => u + 1); toast(`${n.title}: ${n.message}`, { icon: '🔔' }); });
    setSocket(s);
    return () => s.disconnect();
  }, [user?._id]); // eslint-disable-line
  return <Ctx.Provider value={{ socket, unread, setUnread }}>{children}</Ctx.Provider>;
}
