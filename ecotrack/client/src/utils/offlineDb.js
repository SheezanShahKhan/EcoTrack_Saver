const DB_NAME = 'ecotrack-offline';
const DB_VERSION = 1;
export const MAX_OUTBOX_ITEMS = Number(import.meta.env.VITE_OUTBOX_MAX_ITEMS) || 50;

let dbPromise = null;

function openDb() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB unavailable'));
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('outbox')) {
          const s = db.createObjectStore('outbox', { keyPath: 'clientRequestId' });
          s.createIndex('status', 'status');
          s.createIndex('userId', 'userId');
          s.createIndex('createdAt', 'createdAt');
        }
        if (!db.objectStoreNames.contains('snapshots')) {
          db.createObjectStore('snapshots', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('tokens')) {
          db.createObjectStore('tokens', { keyPath: 'targetId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx(storeName, mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(storeName, mode);
    const store = t.objectStore(storeName);
    const req = fn(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

export const put = (store, rec) => tx(store, 'readwrite', (s) => s.put(rec));
export const get = (store, key) => tx(store, 'readonly', (s) => s.get(key));
export const del = (store, key) => tx(store, 'readwrite', (s) => s.delete(key));
export const all = (store) => tx(store, 'readonly', (s) => s.getAll());
export const byIndex = (store, index, value) => tx(store, 'readonly', (s) => s.index(index).getAll(value));

export async function wipeUser(userId) {
  if (!userId) return;
  try {
    const outboxItems = await byIndex('outbox', 'userId', String(userId));
    await Promise.all(outboxItems.map((i) => del('outbox', i.clientRequestId)));
    const tokens = await all('tokens');
    await Promise.all(tokens.filter((t) => String(t.userId) === String(userId)).map((t) => del('tokens', t.targetId)));
    const snaps = await all('snapshots');
    await Promise.all(snaps.filter((s) => s.key.includes(`:${userId}`)).map((s) => del('snapshots', s.key)));
  } catch {
    // ignore when IndexedDB is unavailable
  }
}

export async function wipeAll() {
  try {
    const db = await openDb();
    await Promise.all(['outbox', 'snapshots', 'tokens'].map((name) => new Promise((res) => {
      const t = db.transaction(name, 'readwrite');
      t.objectStore(name).clear();
      t.oncomplete = res;
      t.onerror = res;
    })));
  } catch {
    // ignore
  }
}
