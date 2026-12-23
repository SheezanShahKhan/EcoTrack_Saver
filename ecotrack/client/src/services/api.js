import axios from 'axios';
export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const api = axios.create({ baseURL: `${API_URL}/api`, withCredentials: true });

let accessToken = null;
let refreshPromise = null;
export const getAccessToken = () => accessToken;
export const setAccessToken = (t) => { accessToken = t || null; };

async function doRefresh() {
  const attempt = () => api.post('/auth/refresh');
  try {
    const { data } = await attempt();
    setAccessToken(data.token);
    return data;
  } catch (err) {
    if (err.response?.status === 401 && err.response?.data?.code === 'REFRESH_RACE') {
      await new Promise((r) => setTimeout(r, 600));
      const { data } = await attempt();
      setAccessToken(data.token);
      return data;
    }
    if (err.response) {
      setAccessToken(null);
      localStorage.removeItem('eco_session');
      localStorage.removeItem('eco_user');
      window.dispatchEvent(new Event('eco:logout'));
    }
    throw err;
  }
}

export function refreshAccessToken() {
  if (!refreshPromise) {
    const run = () => (navigator.locks?.request ? navigator.locks.request('eco-refresh', doRefresh) : doRefresh());
    refreshPromise = run().finally(() => { refreshPromise = null; });
  }
  return refreshPromise;
}

api.interceptors.request.use((c) => {
  if (accessToken) c.headers.Authorization = `Bearer ${accessToken}`;
  return c;
});

const AUTH_SKIP = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout'];
api.interceptors.response.use((r) => r, async (e) => {
  const url = e.config?.url || '';
  if (e.response?.status === 401 && !e.config?._retried && !AUTH_SKIP.some((p) => url.includes(p))) {
    e.config._retried = true;
    await refreshAccessToken();
    return api(e.config);
  }
  return Promise.reject(e);
});

export const errMsg = (e) => e.response?.data?.message || (e.code === 'ERR_NETWORK' ? 'Cannot reach the server. Is the API running?' : e.message) || 'Something went wrong';
export default api;
