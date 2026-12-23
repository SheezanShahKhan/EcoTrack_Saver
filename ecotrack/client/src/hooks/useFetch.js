import { useCallback, useEffect, useState } from 'react';
import api, { errMsg } from '../services/api';
import { get as idbGet, put as idbPut } from '../utils/offlineDb';

export default function useFetch(url, params, options) {
  const snapshotKey = options?.snapshotKey;
  const [state, set] = useState({ data: null, loading: true, error: null, stale: null });
  const key = JSON.stringify([url, params, snapshotKey]);
  const load = useCallback(() => {
    if (!url) return;
    set((s) => ({ ...s, loading: true, error: null }));
    api.get(url, { params })
      .then((r) => {
        if (snapshotKey) idbPut('snapshots', { key: snapshotKey, data: r.data, savedAt: Date.now() }).catch(() => {});
        set({ data: r.data, loading: false, error: null, stale: null });
      })
      .catch(async (e) => {
        if (!e.response && snapshotKey) {
          try {
            const snap = await idbGet('snapshots', snapshotKey);
            if (snap) return set({ data: snap.data, loading: false, error: null, stale: snap.savedAt });
          } catch {}
        }
        set({ data: null, loading: false, error: errMsg(e), stale: null });
      });
  }, [key]); // eslint-disable-line
  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load, setData: (d) => set((s) => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })) };
}
