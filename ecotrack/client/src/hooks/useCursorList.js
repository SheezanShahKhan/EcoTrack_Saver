import { useCallback, useEffect, useState } from 'react';
import api, { errMsg } from '../services/api';

export default function useCursorList(url, params = {}, itemsKey) {
  const [items, setItems] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const paramsKey = JSON.stringify(params);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get(url, { params: { ...JSON.parse(paramsKey), limit: 50 } });
      setItems(data[itemsKey] || []);
      setNextCursor(data.nextCursor || null);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [url, paramsKey, itemsKey]);

  useEffect(() => {
    load();
  }, [load]);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const { data } = await api.get(url, { params: { ...JSON.parse(paramsKey), limit: 50, cursor: nextCursor } });
      setItems((prev) => [...prev, ...(data[itemsKey] || [])]);
      setNextCursor(data.nextCursor || null);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoadingMore(false);
    }
  }, [url, paramsKey, itemsKey, nextCursor, loadingMore]);

  return { items, loading, loadingMore, error, hasMore: !!nextCursor, loadMore, reload: load };
}
