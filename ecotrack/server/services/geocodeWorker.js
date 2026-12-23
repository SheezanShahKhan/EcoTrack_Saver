import GeocodeCache from '../models/GeocodeCache.js';
import WasteReport from '../models/WasteReport.js';
import { env } from '../config/env.js';
import { fetchReverse } from './geocode.js';
import { emitTo } from './socket.js';

let running = false;
let stopFlag = false;
let lastCallAt = 0;
let backoffMs = 0;

export async function processOne({ now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const curNow = new Date(now());
  await GeocodeCache.updateMany(
    { status: 'processing', lockedUntil: { $lt: curNow } },
    { $set: { status: 'pending' } },
  );

  const doc = await GeocodeCache.findOneAndUpdate(
    { status: 'pending', nextAttemptAt: { $lte: curNow } },
    { $set: { status: 'processing', lockedUntil: new Date(curNow.getTime() + 30000) }, $inc: { attempts: 1 } },
    { sort: { nextAttemptAt: 1 }, new: true },
  );
  if (!doc) return { processed: false };

  const minInterval = env.NOMINATIM_MIN_INTERVAL_MS;
  const elapsed = now() - lastCallAt;
  if (lastCallAt > 0 && elapsed < minInterval) {
    await sleep(minInterval - elapsed);
  }
  lastCallAt = now();

  let finalStatus = null;
  let result = { available: false, address: null, area: null };

  try {
    result = await fetchReverse(doc.lat, doc.lng);
    backoffMs = 0;
    finalStatus = 'ok';
    await GeocodeCache.updateOne(
      { _id: doc._id },
      {
        $set: {
          status: 'ok',
          address: result.address || '',
          area: result.area || '',
          expiresAt: new Date(now() + env.GEOCODE_CACHE_TTL_DAYS * 86400000),
        },
        $unset: { lockedUntil: '', lastError: '' },
      },
    );
  } catch (err) {
    if (err.status === 403 || err.status === 429) {
      backoffMs = backoffMs ? Math.min(15 * 60000, backoffMs * 2) : 60000;
    }
    if (doc.attempts < 3) {
      await GeocodeCache.updateOne(
        { _id: doc._id },
        {
          $set: {
            status: 'pending',
            nextAttemptAt: new Date(now() + 30000 * doc.attempts),
            lastError: err.message,
          },
          $unset: { lockedUntil: '' },
        },
      );
      return { processed: true, status: 'retry', backoffMs };
    }
    finalStatus = 'failed';
    await GeocodeCache.updateOne(
      { _id: doc._id },
      {
        $set: {
          status: 'failed',
          lastError: err.message,
          expiresAt: new Date(now() + 10 * 60000),
        },
        $unset: { lockedUntil: '' },
      },
    );
  }

  for (const waiterId of doc.waiters || []) {
    emitTo(`user:${waiterId}`, 'geocode:resolved', {
      key: doc.key,
      lat: doc.lat,
      lng: doc.lng,
      address: result.address,
      area: result.area,
      available: finalStatus === 'ok',
    });
  }

  const reportIds = await WasteReport.find({ 'capture.geocodeKey': doc.key, 'capture.addressPending': true }).distinct('_id');
  if (reportIds.length) {
    await WasteReport.updateMany(
      { 'capture.geocodeKey': doc.key, 'capture.addressPending': true },
      {
        $set: {
          'capture.address': result.address || '',
          'capture.area': result.area || '',
          'capture.addressPending': false,
        },
      },
    );
    for (const id of reportIds) {
      emitTo('role:admin', 'report:update', { id: String(id), at: new Date(now()).toISOString() });
    }
  }

  return { processed: true, status: finalStatus, key: doc.key };
}

export function startGeocodeWorker(opts = {}) {
  if (!env.GEOCODE_WORKER || running) return false;
  running = true;
  stopFlag = false;
  const now = opts.now || (() => Date.now());
  const sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));

  (async () => {
    while (!stopFlag) {
      try {
        const res = await processOne({ now, sleep });
        if (backoffMs > 0) await sleep(backoffMs);
        else if (!res.processed) await sleep(1500);
      } catch (err) {
        console.error('geocodeWorker error:', err);
        await sleep(1500);
      }
    }
    running = false;
  })();
  return true;
}

export function stopGeocodeWorker() {
  stopFlag = true;
  running = false;
  lastCallAt = 0;
  backoffMs = 0;
}

export function getGeocodeWorkerStatus() {
  return { enabled: running };
}
