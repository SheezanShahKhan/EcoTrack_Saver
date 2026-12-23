import mongoose from 'mongoose';

export const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : undefined);

export const oid = (v) => (typeof v === 'string' && mongoose.isValidObjectId(v) && /^[0-9a-f]{24}$/i.test(v) ? v : null);

export const oneOf = (v, allowed) => (typeof v === 'string' && allowed.includes(v) ? v : undefined);

export const csvIn = (v, allowed) => {
  if (typeof v !== 'string') return undefined;
  const items = v.split(',').map((s) => s.trim()).filter((s) => allowed.includes(s));
  return items.length ? { $in: [...new Set(items)] } : undefined;
};

export const num = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '') ? Number(v) : NaN);

export const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
