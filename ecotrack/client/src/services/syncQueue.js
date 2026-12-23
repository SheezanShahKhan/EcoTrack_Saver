import toast from 'react-hot-toast';
import api, { errMsg } from '../services/api';
import { put, del, byIndex, get, MAX_OUTBOX_ITEMS } from '../utils/offlineDb';

const TERMINAL_CODES = new Set(['ALREADY_COMPLETED', 'INVALID_TRANSITION', 'CAPTURE_TOKEN_INVALID', 'GEOFENCE_FAILED', 'GEOFENCE_NO_GPS', 'GPS_ACCURACY_LOW']);
const TERMINAL_STATUSES = new Set([400, 409, 413, 415, 422]);

function computeBackoffMs(attempts) {
  const base = Math.min(3600000, 5000 * (3 ** Math.max(0, attempts - 1)));
  const jitter = 0.8 + Math.random() * 0.4;
  return Math.round(base * jitter);
}

export async function enqueueCompletion({ userId, reportId, code, capture, notes, clientRequestId }) {
  const existing = await byIndex('outbox', 'userId', String(userId));
  if (existing.length >= MAX_OUTBOX_ITEMS) {
    toast.error(`Offline outbox is full (${MAX_OUTBOX_ITEMS} items)`);
    return false;
  }
  navigator.storage?.persist?.().catch(() => {});

  const tokRec = await get('tokens', reportId).catch(() => null);
  const fields = {
    captureSource: capture.source,
    capturedAt: capture.capturedAt || undefined,
    lat: capture.lat,
    lng: capture.lng,
    accuracy: capture.accuracy,
    address: capture.address || '',
    area: capture.area || '',
    locationPermission: capture.locationPermission,
    notes: notes || '',
    captureToken: capture.captureToken || tokRec?.captureToken || undefined,
    offlineQueued: 'true',
  };

  await put('outbox', {
    clientRequestId,
    userId: String(userId),
    kind: 'completion',
    code: code || reportId,
    endpoint: `/collector/tasks/${reportId}/complete`,
    fields,
    photo: capture.blob,
    createdAt: Date.now(),
    attempts: 0,
    nextAttemptAt: Date.now(),
    status: 'queued',
    lastError: null,
    lastCode: null,
  });
  toast.success('Saved offline, it will upload automatically.');
  return true;
}

async function runSync(userId) {
  if (!userId || !navigator.onLine) return;
  const items = (await byIndex('outbox', 'userId', String(userId)))
    .filter((i) => ['queued', 'failed-retriable'].includes(i.status) && (i.nextAttemptAt || 0) <= Date.now())
    .sort((a, b) => a.createdAt - b.createdAt);

  for (const item of items) {
    if (!navigator.onLine) break;
    await put('outbox', { ...item, status: 'syncing' });
    const fd = new FormData();
    fd.append('photo', item.photo, 'capture.jpg');
    for (const [k, v] of Object.entries(item.fields)) {
      if (v !== undefined && v !== null) fd.append(k, String(v));
    }
    fd.append('clientRequestId', item.clientRequestId);

    try {
      await api.post(item.endpoint, fd);
      await del('outbox', item.clientRequestId);
      toast.success(`Completion for ${item.code} uploaded`);
      window.dispatchEvent(new CustomEvent('eco:outbox-synced', { detail: { clientRequestId: item.clientRequestId, endpoint: item.endpoint } }));
    } catch (err) {
      if (!err.response) {
        const attempts = (item.attempts || 0) + 1;
        await put('outbox', {
          ...item,
          attempts,
          status: attempts >= 8 ? 'failed' : 'queued',
          nextAttemptAt: Date.now() + computeBackoffMs(attempts),
          lastError: 'Network error',
        });
        continue;
      }
      const status = err.response.status;
      const code = err.response.data?.code;
      if (status === 401) {
        await put('outbox', { ...item, status: 'queued' });
        break;
      }
      if (TERMINAL_STATUSES.has(status) || TERMINAL_CODES.has(code)) {
        await put('outbox', {
          ...item,
          status: 'conflict',
          lastError: errMsg(err),
          lastCode: code || String(status),
        });
        continue;
      }
      const attempts = (item.attempts || 0) + 1;
      const retryAfter = Number(err.response.headers?.['retry-after']);
      const delay = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : computeBackoffMs(attempts);
      await put('outbox', {
        ...item,
        attempts,
        status: attempts >= 8 ? 'failed' : 'queued',
        nextAttemptAt: Date.now() + delay,
        lastError: errMsg(err),
        lastCode: code || String(status),
      });
    }
  }
}

export async function processOutbox(userId) {
  if (!userId) return;
  if (navigator.locks?.request) {
    return navigator.locks.request('eco-outbox', { ifAvailable: true }, (lock) => (lock ? runSync(userId) : undefined));
  }
  return runSync(userId);
}
