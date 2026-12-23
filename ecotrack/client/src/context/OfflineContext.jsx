import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';
import { byIndex, del, put } from '../utils/offlineDb';
import { processOutbox } from '../services/syncQueue';

const Ctx = createContext({ online: true, items: [], queued: 0, conflicts: 0, syncNow: async () => {}, retry: async () => {}, discard: async () => {}, refresh: async () => {} });
export const useOffline = () => useContext(Ctx);

export function OfflineProvider({ children }) {
  const { user } = useAuth();
  const [online, setOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [items, setItems] = useState([]);

  const refresh = useCallback(async () => {
    if (!user?._id) { setItems([]); return; }
    try {
      const list = await byIndex('outbox', 'userId', String(user._id));
      setItems(list.sort((a, b) => a.createdAt - b.createdAt));
    } catch {
      setItems([]);
    }
  }, [user?._id]);

  const syncNow = useCallback(async () => {
    if (!user?._id) return;
    await processOutbox(user._id);
    await refresh();
  }, [user?._id, refresh]);

  const retry = useCallback(async (id) => {
    const item = items.find((i) => i.clientRequestId === id);
    if (!item) return;
    await put('outbox', { ...item, status: 'queued', attempts: 0, nextAttemptAt: Date.now() });
    await syncNow();
  }, [items, syncNow]);

  const discard = useCallback(async (id) => {
    await del('outbox', id);
    await refresh();
  }, [refresh]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    const onOnline = () => { setOnline(true); syncNow(); };
    const onOffline = () => setOnline(false);
    const onVis = () => { if (document.visibilityState === 'visible') syncNow(); };
    const onSynced = () => refresh();
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('eco:outbox-synced', onSynced);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('eco:outbox-synced', onSynced);
    };
  }, [syncNow, refresh]);

  useEffect(() => {
    if (!user?._id || !items.length) return;
    const id = setInterval(() => syncNow(), 30000);
    return () => clearInterval(id);
  }, [user?._id, items.length, syncNow]);

  const queued = items.filter((i) => ['queued', 'syncing', 'failed-retriable'].includes(i.status)).length;
  const conflicts = items.filter((i) => ['conflict', 'failed'].includes(i.status)).length;

  return (
    <Ctx.Provider value={{ online, items, queued, conflicts, syncNow, retry, discard, refresh }}>
      {children}
    </Ctx.Provider>
  );
}
