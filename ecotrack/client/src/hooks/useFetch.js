import { useCallback, useEffect, useState } from 'react';
import api, { errMsg } from '../services/api';
export default function useFetch(url, params) {
  const [state, set] = useState({ data: null, loading: true, error: null });
  const key = JSON.stringify([url, params]);
  const load = useCallback(() => {
    if (!url) return;
    set((s) => ({ ...s, loading: true, error: null }));
    api.get(url, { params }).then((r) => set({ data: r.data, loading: false, error: null })).catch((e) => set({ data: null, loading: false, error: errMsg(e) }));
  }, [key]); // eslint-disable-line
  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load, setData: (d) => set((s) => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })) };
}
