import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { httpError } from './helpers.js';
import { oid } from './sanitize.js';

export function parseLimit(q, def = env.PAGE_DEFAULT_LIMIT, max = env.PAGE_MAX_LIMIT) {
  if (q === undefined || q === '') return def;
  const s = String(q).trim();
  if (!/^-?\d+$/.test(s)) throw httpError(422, `limit must be an integer between 1 and ${max}`);
  const n = Number.parseInt(s, 10);
  if (!Number.isFinite(n) || n < 1 || n > max) {
    throw httpError(422, `limit must be an integer between 1 and ${max}`);
  }
  return n;
}

export function encodeCursor(doc, tag) {
  const t = new Date(doc.createdAt).getTime();
  return Buffer.from(JSON.stringify({ t, id: String(doc._id), e: tag })).toString('base64url');
}

export function decodeCursor(str, expectedTag) {
  if (!str) return null;
  if (typeof str !== 'string') throw httpError(400, 'Invalid cursor', 'CURSOR_INVALID');
  try {
    const obj = JSON.parse(Buffer.from(str, 'base64url').toString('utf8'));
    if (typeof obj?.t !== 'number' || !Number.isFinite(obj.t) || !oid(obj?.id)) {
      throw new Error('bad shape');
    }
    if (expectedTag && obj.e !== expectedTag) {
      throw new Error('wrong endpoint');
    }
    return { t: obj.t, id: new mongoose.Types.ObjectId(obj.id) };
  } catch {
    throw httpError(400, 'Invalid cursor', 'CURSOR_INVALID');
  }
}

export function cursorFilter(cursor) {
  if (!cursor) return null;
  const d = new Date(cursor.t);
  return {
    $or: [
      { createdAt: { $lt: d } },
      { createdAt: d, _id: { $lt: cursor.id } },
    ],
  };
}

export function nextCursor(docs, limit, tag) {
  const items = docs.slice(0, limit);
  const next = docs.length > limit && items.length ? encodeCursor(items[items.length - 1], tag) : null;
  return { items, nextCursor: next };
}
