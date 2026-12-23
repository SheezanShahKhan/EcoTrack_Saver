import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

function makeLimiter({ windowMs, maxKey, keyGenerator, skipSuccessfulRequests = false }) {
  return rateLimit({
    windowMs,
    limit: () => env[maxKey],
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests,
    skip: () => process.env.NODE_ENV === 'test' && !env.RATE_LIMIT_TEST,
    ...(keyGenerator ? { keyGenerator } : {}),
    handler: (req, res) => {
      res.status(429).json({
        message: 'Too many requests, please try again later',
        code: 'RATE_LIMITED',
      });
    },
  });
}

const byUser = (req) => req.user?.id || req.ip;

export const api = makeLimiter({ windowMs: 15 * MIN, maxKey: 'RATE_API_MAX' });
export const login = makeLimiter({
  windowMs: 15 * MIN,
  maxKey: 'RATE_LOGIN_MAX',
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `${req.ip}|${String(req.body?.email || '').toLowerCase()}`,
});
export const register = makeLimiter({ windowMs: HOUR, maxKey: 'RATE_REGISTER_MAX' });
export const refresh = makeLimiter({ windowMs: 15 * MIN, maxKey: 'RATE_REFRESH_MAX' });
export const upload = makeLimiter({ windowMs: HOUR, maxKey: 'RATE_UPLOAD_MAX', keyGenerator: byUser });
export const completion = makeLimiter({ windowMs: HOUR, maxKey: 'RATE_COMPLETION_MAX', keyGenerator: byUser });
export const ai = makeLimiter({ windowMs: HOUR, maxKey: 'RATE_AI_MAX', keyGenerator: byUser });
export const geo = makeLimiter({ windowMs: MIN, maxKey: 'RATE_GEO_MAX', keyGenerator: byUser });
export const captureToken = makeLimiter({ windowMs: HOUR, maxKey: 'RATE_CAPTURE_TOKEN_MAX', keyGenerator: byUser });
export const ingest = makeLimiter({
  windowMs: MIN,
  maxKey: 'RATE_INGEST_MAX',
  keyGenerator: (req) => (req.body?.binId ? String(req.body.binId).toUpperCase() : req.ip),
});
export const publicRead = makeLimiter({ windowMs: MIN, maxKey: 'RATE_PUBLIC_MAX' });
export const reopen = makeLimiter({ windowMs: DAY, maxKey: 'RATE_REOPEN_MAX', keyGenerator: byUser });

export default { api, login, register, refresh, upload, completion, ai, geo, captureToken, ingest, publicRead, reopen };
