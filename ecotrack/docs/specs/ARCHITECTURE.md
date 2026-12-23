# EcoTrack Hardening: Technical Blueprint (`docs/spec/ARCHITECTURE.md`)

> Baseline: GitHub `SheezanShahKhan/EcoTrack_Saver` `main` @ `48c9cf4`. Every path below is relative to the **repository root**, so the app lives in `ecotrack/server/` and `ecotrack/client/`.
> This file is the contract. `IMPLEMENTATION_PLAN.md` says *when* and *in what order*; `AGENTS.md` says *how to behave*; `.agents/workflows/qa-audit.md` says *how each phase is judged*.
> Anything marked **(P1)–(P4)** is introduced in that phase and must not appear earlier.

---

## 0. Ground truth and invariants

### 0.1 What exists today (verified against source)
| Area | Fact |
|---|---|
| Modules | Server and client are ESM (`"type":"module"`). Node 18+ (global `fetch`, `AbortSignal.timeout`). |
| Server libs | express 4.21, mongoose 8.24, jsonwebtoken 9, bcrypt 5 (cost 12), helmet 8, express-rate-limit 7.5.1, express-validator 7, multer 1.4.5-lts (memory storage), socket.io 4.8, cloudinary 2. |
| Client libs | react 18, vite 5, tailwind 3, react-router 6, axios, react-leaflet 4 / leaflet 1.9, recharts, socket.io-client, react-hot-toast, lucide-react 0.462. |
| Models (collection) | `User`(users) `Collector`(collectors) `WasteReport`(wastereports) `PickupRequest`(pickuprequests) `SmartBin`(smartbins) `Notification`(notifications). **Never rename or re-pluralize.** |
| Roles | `citizen`, `collector`, `admin` (`User.role`). Public signup is always `citizen`. |
| Rooms | `user:<userId>`, `role:<role>` (joined in `services/socket.js`). |
| Report status | `STATUSES = ['Pending','Under Review','Approved','Assigned','In Progress','Completed','Rejected']`; `taskStatus ∈ ['Assigned','Accepted','In Progress','Completed']`. |
| Capture fields | multipart text fields `captureSource` (`live-camera`\|`gallery-upload`), `capturedAt`, `lat`, `lng`, `accuracy`, `address`, `area`, `locationPermission`; file field `photo` (reports and completion) or `image` (`/ai/classify`). |
| Error shape | `{ "message": "<text>" }`, produced by `errorHandler` from `httpError(status, message)`. |
| Auth transport | `Authorization: Bearer <jwt>`. Client key `localStorage.eco_token`. Socket handshake `auth: { token }`. |

### 0.2 Global invariants (every phase)
1. **Backward compatible responses.** Existing keys never disappear or change type. New keys are additive.
2. **Existing routes keep method, path, role guard and success shape.** Behaviour may become *stricter* only where §9 lists it explicitly.
3. **Seed accounts keep working:** `admin@ecotrack.local / Admin@12345`, `collector@ecotrack.local / Collector@123`, `citizen@ecotrack.local / Citizen@123`; seed bins `BIN-001..004` with the coordinates in `seed.js`.
4. **No silent fakes.** Demo AI results stay labelled `mode:'demo'` and are only returned when the caller explicitly asked (`demo=true`). A failed geocode returns `null` address, never invented text. A failed security check fails closed.
5. **Pure MERN.** MongoDB (2dsphere, TTL, `$geoNear`, `$nearSphere`, `$geoWithin`), Express, React/Vite/Tailwind, Node, Socket.IO, Leaflet. No Redis/queue/other DB/other-language service.
6. **Minimum MongoDB: 5.0** (works on 4.4 but 5.0+ is the tested target; `mongodb-memory-server` is pinned accordingly).

---

## 1. Global mechanics (P1 unless stated)

### 1.1 Error contract extension
`ecotrack/server/utils/helpers.js` (additive; existing 2-arg calls unchanged):

```js
export const httpError = (status, message, errorCode, extra) =>
  Object.assign(new Error(message), { status }, errorCode ? { errorCode } : {}, extra ? { extra } : {});
```

`ecotrack/server/middleware/error.js`, last line becomes:

```js
res.status(status).json({
  message: status >= 500 && process.env.NODE_ENV === 'production' ? 'Server error' : message,
  ...(err.errorCode && { code: err.errorCode }),
  ...(err.extra || {}),
});
```
Rules: `code` is a stable SCREAMING_SNAKE string (registry in §3.0). `extra` is a flat object of safe, non-secret fields (e.g. `{ distanceM, radiusM }`, `{ demoAvailable: true }`). The existing `err.demoAvailable = true` in `aiClassifier.js` is **replaced** by `httpError(502, msg, 'AI_UNAVAILABLE', { demoAvailable: true })` in P4 (until then leave it; the client already falls back to `status === 502`).
Also change the non-production 500 behaviour: keep `err.message` in development/test only when `NODE_ENV !== 'production'` (already so); additionally never include `err.stack`.

### 1.2 Env module: `ecotrack/server/config/env.js` (new)
A **lazy typed accessor** so tests can mutate `process.env` per test:

```js
const SPEC = { PORT: ['int', 5000], JWT_EXPIRES_IN: ['str', '15m'], CLUSTER_RADIUS_M: ['int', 75], /* ...every var in §8 */ };
export const env = new Proxy({}, { get: (_, k) => parse(k) });   // parse() reads process.env[k] on every access, applies type + default
export function assertEnv() { /* throws with a readable list when invalid */ }
```
Types: `int`, `float`, `bool` (`'true'`/`'1'`), `str`, `list` (comma-split, trimmed), `json`. `assertEnv()` rules: `JWT_SECRET` required; in `NODE_ENV=production` it must be ≥ 32 chars and must not equal the `.env.example` placeholder; `COOKIE_SAMESITE=none` requires `COOKIE_SECURE=true`. `server.js` replaces its single `JWT_SECRET` check with `assertEnv()` (keep the existing error text as the first line of the thrown message so the README remains true). **Existing code keeps reading `process.env.X` directly.** Only new code uses `env`.

### 1.3 Route mounting (merge-safety)
`routes/index.js` stays the single entry. New endpoints live in two new routers so the teammate's file takes only ~25 lines of diff:

| File | Mounted | Contains |
|---|---|---|
| `ecotrack/server/routes/publicOps.js` | in `routes/index.js` **after the public block, before `r.use(protect)`** : `r.use(publicOps);` | `POST /auth/refresh`, `POST /auth/logout`, `GET /public/sla` (P4) |
| `ecotrack/server/routes/ops.js` | in `routes/index.js` **immediately before `export default r;`** : `r.use(ops);` | every new authenticated route. Each route declares its own `authorize(...)` explicitly (defence in depth). |

Because `ops` is mounted after `r.use('/admin', authorize('admin'))`, any `/admin/*` route in it is double-guarded.

### 1.4 Validation and sanitising helpers (new, `utils/sanitize.js`)
```js
export const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : undefined);   // rejects objects/arrays → undefined
export const oid = (v) => (typeof v === 'string' && mongoose.isValidObjectId(v) && /^[0-9a-f]{24}$/i.test(v) ? v : null);
export const oneOf = (v, allowed) => (typeof v === 'string' && allowed.includes(v) ? v : undefined);
export const csvIn = (v, allowed) => /* "a,b" → { $in:[...] } filtered through allowed, else undefined */;
export const num = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '') ? Number(v) : NaN);   // null/''/[]/true → NaN
export const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
```
Rule: **no `req.query.*` or `req.body.*` value is ever placed into a Mongo filter without passing through one of these.**

### 1.5 Pagination util (P3, `utils/pagination.js`)
Opaque cursor = base64url(JSON `{ t: <createdAt ms>, id: "<_id>" }`).
```js
parseLimit(q, def = env.PAGE_DEFAULT_LIMIT, max = env.PAGE_MAX_LIMIT)   // int in [1,max]
decodeCursor(str)  // throws httpError(400,'Invalid cursor','CURSOR_INVALID')
cursorFilter(cursor) // → { $or: [ { createdAt: { $lt: new Date(t) } }, { createdAt: new Date(t), _id: { $lt: id } } ] }
nextCursor(docs, limit) // fetch limit+1, return { items: docs.slice(0,limit), nextCursor: docs.length > limit ? encode(last) : null }
```
Sort is always `{ createdAt: -1, _id: -1 }` and is backed by a compound index (§2).

### 1.6 Geo util (P1 partial, P2 full, `utils/geo.js`)
`haversineMeters(a, b)`, `toPoint(lng, lat)`, `bboxPolygon(w,s,e,n)`, `bboxFilter(field, bbox)` (§3.10), `isValidLatLng(lat,lng)`, `bearing-free nearest-neighbour order(origin, stops)`. All GeoJSON coordinates are **[lng, lat]**. All distances are **metres**.

---

## 2. Data models and indexes

> Convention for every schema edit: add fields at the end of the existing object, add `schema.index(...)` lines next to the existing index lines, keep default exports. Do not reorder or reformat existing lines.

### 2.1 `User` (modify, P1)
```js
// add inside userSchema fields
tokenVersion: { type: Number, default: 0 },   // bump to invalidate every access token + (with RefreshToken.updateMany) every session
```
`toJSON` transform adds `delete r.tokenVersion;`. No new index.

### 2.2 `RefreshToken` (new, P1): `ecotrack/server/models/RefreshToken.js`
```js
import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  tokenHash: { type: String, required: true, unique: true },   // sha256 hex of the raw cookie value; raw value is never stored
  family: { type: String, required: true },                    // uuid shared by one rotation chain
  expiresAt: { type: Date, required: true },
  revokedAt: Date,
  replacedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'RefreshToken' },
  userAgent: { type: String, maxlength: 200 },
  ip: { type: String, maxlength: 64 },
}, { timestamps: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });    // TTL: document removed at expiry (revoked docs stay until then so reuse stays detectable)
schema.index({ user: 1, revokedAt: 1 });
schema.index({ family: 1 });
export default mongoose.model('RefreshToken', schema);
```
(`tokenHash` gets its unique index from `unique: true`; do not declare it twice.)

### 2.3 `SmartBin` (modify, P1)
Add fields:
```js
geo: { type: { type: String, enum: ['Point'] }, coordinates: { type: [Number], default: undefined } },  // derived [lng,lat]; GeoJSON twin of location
apiKeyHash: { type: String, select: false },          // sha256 hex of the device key
apiKeyPrefix: { type: String },                       // first 12 chars of the key, safe to show in the admin UI
apiKeyRotatedAt: Date,
apiKeyRevokedAt: Date,
apiKeyLastUsedAt: Date,
fault: { state: { type: String, enum: ['none', 'oscillating'], default: 'none' }, reason: String, since: Date },
recentReadings: { type: [{ v: Number, at: Date, _id: false }], default: [], select: false },   // ring buffer, newest last, max 12
```
Hooks and indexes:
```js
schema.pre('validate', function () {   // keep geo in step with location (existing code only ever sets location on create)
  const { lat, lng } = this.location || {};
  if (Number.isFinite(lat) && Number.isFinite(lng) && (this.isNew || this.isModified('location.lat') || this.isModified('location.lng') || !this.geo?.coordinates?.length))
    this.geo = { type: 'Point', coordinates: [lng, lat] };
});
schema.index({ geo: '2dsphere' });
schema.index({ apiKeyHash: 1 }, { unique: true, sparse: true });
schema.index({ assignedCollector: 1, fillPercentage: -1 });
schema.set('toJSON', { transform: (d, r) => { delete r.apiKeyHash; delete r.recentReadings; return r; } });   // __v intentionally still exposed (unchanged behaviour)
```
**Do not touch** the existing `statusFor` export or the existing `pre('save')` status/priority hook. `location.{lat,lng,address}` stays authoritative; the client reads only `location`.

### 2.4 `WasteReport` (modify, P1 then P2, P3, P4)
Export the two sub-schemas (`export const photoSchema`, `export const captureSchema`: add the word `export`, nothing else) so `Incident` can reuse them.

**P1**
```js
// photoSchema: add
sha256: String,            // sha256 of the ORIGINAL uploaded bytes (duplicate detection)
width: Number, height: Number, bytes: Number, mime: String,   // describe the STORED re-encoded image
// captureSchema: add
flags: { type: [String], default: [] },   // vocabulary in §4.4
```
Indexes:
```js
schema.index({ citizen: 1, createdAt: -1, _id: -1 });
schema.index({ status: 1, createdAt: -1, _id: -1 });
schema.index({ 'photo.sha256': 1 }, { sparse: true });
schema.index({ assignedCollector: 1, taskStatus: 1, updatedAt: -1 });
```
**P2**
```js
export const STATUSES = ['Pending','Under Review','Approved','Assigned','In Progress','Completed','Rejected','Pending Verification','Reopened']; // existing order preserved, new values appended
incident: { type: mongoose.Schema.Types.ObjectId, ref: 'Incident', index: true },
reopenCount: { type: Number, default: 0 },
triage: { rule: String, autoApproved: Boolean, notes: { type: [String], default: undefined } },
verification: { dueAt: Date, resolution: { type: String, enum: ['confirmed', 'auto-closed', 'reopened'] }, resolvedAt: Date },
// completion gets (additive):  by: { type: ObjectId, ref: 'User' }, clientRequestId: String,
//   geofence: { checked: Boolean, passed: Boolean, distanceM: Number, radiusM: Number, reason: String }
completionHistory: { type: [{ photo: photoSchema, capture: captureSchema, notes: String, completedAt: Date, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, reopenedAt: Date, reopenReason: String, _id: false }], default: undefined },
```
Index: `schema.index({ status: 1, 'verification.dueAt': 1 }, { partialFilterExpression: { status: 'Pending Verification' } });`
**P3**
```js
clientRequestId: { type: String, maxlength: 64 },   // idempotency key for POST /reports
// captureSchema: add
trust: { type: String, enum: ['attested', 'unattested', 'offline-queued'], default: 'unattested' },
tokenId: { type: mongoose.Schema.Types.ObjectId, ref: 'CaptureToken' },
```
Index: `schema.index({ citizen: 1, clientRequestId: 1 }, { unique: true, partialFilterExpression: { clientRequestId: { $type: 'string' } } });`
**P4**: `captureSchema` add `geocodeKey: String, addressPending: Boolean`.

Existing `schema.index({ geo: '2dsphere' })` and `{ createdAt: -1 }` stay.

### 2.5 `PickupRequest` (modify, P2)
```js
completedAt: Date,
completedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
completionNotes: { type: String, trim: true, maxlength: 500 },
```
Index: `schema.index({ assignedCollector: 1, status: 1 });`. Status enum unchanged.

### 2.6 `Notification` (modify, P1)
`schema.index({ createdAt: 1 }, { expireAfterSeconds: (Number(process.env.NOTIFICATION_TTL_DAYS) || 90) * 86400 });` The existing compound index stays. (`dotenv/config` is the first import of `server.js` and `seed.js`, so env is populated before models load; tests must set env before importing the app.)

### 2.7 `Collector` (no change)
`completedCount` semantics change in P2: incremented at **verification finalization**, not at collector completion (see §5.6).

### 2.8 `Incident` (new, P2): `ecotrack/server/models/Incident.js`
```js
import mongoose from 'mongoose';
import crypto from 'crypto';
import { CATEGORIES, PRIORITIES, photoSchema, captureSchema } from './WasteReport.js';

export const INCIDENT_STATUSES = ['Pending','Under Review','Approved','Assigned','In Progress','Pending Verification','Completed','Rejected','Reopened'];
export const CLUSTERABLE = ['Pending','Under Review','Approved','Assigned','Reopened'];     // a new report may join only these
export const OPEN = ['Pending','Under Review','Approved','Assigned','In Progress','Reopened']; // SLA clock running

const oid = (ref) => ({ type: mongoose.Schema.Types.ObjectId, ref });
const schema = new mongoose.Schema({
  code: { type: String, unique: true },                                   // INC-<base36 time><4 hex>, set in pre('validate') like complaintId
  category: { type: String, enum: CATEGORIES, required: true },
  geo: { type: { type: String, enum: ['Point'] }, coordinates: { type: [Number], default: undefined } },   // running centroid of member reports
  geoMissing: { type: Boolean, default: false },                           // true when no member has GPS (never clusters, never in $geoNear)
  address: String, area: String,                                           // copied from the first report that has them
  reports: [oid('WasteReport')],                                           // max 200
  reporters: [oid('User')],                                                // distinct citizens
  reportCount: { type: Number, default: 1, min: 1 },
  reporterCount: { type: Number, default: 1, min: 1 },
  verifiedReportCount: { type: Number, default: 0 },
  status: { type: String, enum: INCIDENT_STATUSES, default: 'Pending' },
  taskStatus: { type: String, enum: ['Assigned', 'Accepted', 'In Progress', 'Completed'] },
  priority: { type: String, enum: PRIORITIES, default: 'Medium' },
  priorityScore: { type: Number, default: 0 },
  assignedCollector: oid('User'),
  firstReportAt: { type: Date, required: true },
  lastReportAt: Date,
  sla: {
    startAt: Date, dueAt: Date, cycle: { type: Number, default: 1 },
    escalationLevel: { type: Number, default: 0, min: 0, max: 3 },
    lastEscalatedAt: Date, breachedAt: Date, resolvedAt: Date,            // resolvedAt = collector completion time (clock stops there)
  },
  completion: {
    photo: photoSchema, capture: captureSchema, notes: String, completedAt: Date, by: oid('User'), clientRequestId: String,
    geofence: { checked: Boolean, passed: Boolean, distanceM: Number, radiusM: Number, reason: String },
  },
  verification: {
    dueAt: Date, confirmedBy: [oid('User')], resolvedAt: Date,
    resolution: { type: String, enum: ['confirmed', 'auto-closed', 'reopened'] },
    reopenReason: String, reopenedBy: oid('User'), reopenPhoto: photoSchema,
  },
  reopenCount: { type: Number, default: 0 },
  needsAdminReview: { type: Boolean, default: false },
  triage: { rule: String, autoApproved: Boolean, notes: { type: [String], default: undefined } },
  completionHistory: { type: [{ photo: photoSchema, capture: captureSchema, notes: String, completedAt: Date, by: oid('User'), reopenedAt: Date, reopenReason: String, _id: false }], default: undefined },
  statusHistory: [{ status: String, note: String, by: oid('User'), at: { type: Date, default: Date.now }, _id: false }],
}, { timestamps: true });

schema.pre('validate', function () { if (!this.code) this.code = `INC-${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(2).toString('hex').toUpperCase()}`; });

schema.index({ geo: '2dsphere' });                                                              // $nearSphere (cluster), $geoNear (queue), $geoWithin (viewport)
schema.index({ status: 1, priorityScore: -1 });
schema.index({ assignedCollector: 1, status: 1, priorityScore: -1 });
schema.index({ category: 1, status: 1, firstReportAt: -1 });
schema.index({ 'sla.dueAt': 1 }, { partialFilterExpression: { status: { $in: OPEN } } });      // SLA sweep
schema.index({ 'verification.dueAt': 1 }, { partialFilterExpression: { status: 'Pending Verification' } });  // verification sweep
schema.index({ createdAt: -1, _id: -1 });
export default mongoose.model('Incident', schema);
```
Collection `incidents`. `Incident.geo` is the **only** 2dsphere index on that collection, so `$geoNear` needs no `key`. `SmartBin` also has exactly one. `WasteReport` has exactly one (`geo`). **Never add a second geo index to any of these collections without adding `key:` to every `$geoNear`.**

### 2.9 `CaptureToken` (new, P3): `ecotrack/server/models/CaptureToken.js`
```js
const schema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true },
  purpose: { type: String, enum: ['report', 'completion'], required: true },
  target: { type: ObjectId, ref: 'WasteReport' },        // completion only: the report the collector opened (must be assigned to them)
  incident: { type: ObjectId, ref: 'Incident' },
  mode: { type: String, enum: ['standard', 'field'], default: 'standard' },
  tokenHash: { type: String, required: true, unique: true },   // sha256 hex of the raw token (raw is returned once and never stored)
  issuedAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true },
  usedAt: Date,
  usedFor: { kind: { type: String, enum: ['report', 'completion'] }, id: ObjectId },
  ip: { type: String, maxlength: 64 }, userAgent: { type: String, maxlength: 200 },
});
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });   // TTL
schema.index({ user: 1, issuedAt: -1 });
```

### 2.10 `GeocodeCache` (new, P4): `ecotrack/server/models/GeocodeCache.js`
```js
const schema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },           // `${lat.toFixed(4)},${lng.toFixed(4)}` (~11 m grid)
  lat: Number, lng: Number,                                      // grid-centre values used for the upstream call
  status: { type: String, enum: ['pending', 'processing', 'ok', 'failed'], default: 'pending' },
  address: String, area: String,
  attempts: { type: Number, default: 0 },
  nextAttemptAt: { type: Date, default: Date.now },
  lockedUntil: Date,
  lastError: String,
  waiters: { type: [ObjectId], default: [] },                   // users to notify via socket (cap 20)
  expiresAt: { type: Date, required: true },                    // ok: +GEOCODE_CACHE_TTL_DAYS; failed: +10 min; pending: +1 h
}, { timestamps: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
schema.index({ status: 1, nextAttemptAt: 1 });
```

### 2.11 Index inventory (the QA workflow asserts these exist)
| Collection | Index | Purpose |
|---|---|---|
| wastereports | `geo 2dsphere` (existing) | viewport `$geoWithin` (P3), travel check |
| wastereports | `{citizen:1,createdAt:-1,_id:-1}`, `{status:1,createdAt:-1,_id:-1}`, `{photo.sha256:1}` sparse, `{assignedCollector:1,taskStatus:1,updatedAt:-1}` | lists, dup check |
| wastereports | `{citizen:1,clientRequestId:1}` unique partial (P3) | idempotency |
| wastereports | `{status:1,verification.dueAt:1}` partial (P2) | verification sweep |
| incidents | `geo 2dsphere`; `{status,priorityScore}`; `{assignedCollector,status,priorityScore}`; `{category,status,firstReportAt}`; partial `{sla.dueAt}`; partial `{verification.dueAt}`; `{createdAt,_id}` | cluster, queue, sweeps, lists |
| smartbins | `geo 2dsphere`; `apiKeyHash` unique sparse; `{assignedCollector,fillPercentage}` | queue, ingest |
| refreshtokens | `tokenHash` unique; TTL `expiresAt`; `{user,revokedAt}`; `{family}` | auth |
| capturetokens | `tokenHash` unique; TTL `expiresAt`; `{user,issuedAt}` | capture |
| geocodecaches | `key` unique; TTL `expiresAt`; `{status,nextAttemptAt}` | geocode |
| notifications | existing compound + TTL `createdAt` | retention |
| pickuprequests | `{assignedCollector,status}` (P2) | collector pickup view |


---

## 3. REST API contracts

Conventions: all paths are under `/api`. `Auth` column: `-` public, `any` any authenticated role, otherwise the roles passed to `authorize(...)`. Bodies are JSON unless marked *multipart*. Validation is express-validator in the route (then the existing `validate` middleware → `422 {message}`) for simple bodies, and `utils/sanitize.js` + service-level checks for everything else. Unless stated, success is `200`.

### 3.0 Error code registry and rate-limit tiers

| `code` | HTTP | Meaning |
|---|---|---|
| `RATE_LIMITED` | 429 | any limiter (body `{message:'Too many requests, please try again later', code:'RATE_LIMITED'}`; send standard `RateLimit-*` headers) |
| `INVALID_IMAGE` | 415 | not a decodable JPEG/PNG/WebP, animated, or over the pixel cap |
| `REFRESH_INVALID` | 401 | missing/expired/unknown refresh cookie |
| `REFRESH_REUSED` | 401 | rotated token presented again (family revoked) |
| `REFRESH_RACE` | 401 | rotated token presented within the grace window (family kept; client retries once) |
| `ORIGIN_FORBIDDEN` | 403 | cookie-auth route called with a disallowed `Origin` |
| `DEVICE_KEY_INVALID` | 401 | unknown, revoked, or mismatched bin key (message is always the same: `Invalid device key`) |
| `INVALID_TRANSITION` | 409 (new routes) / 400 (legacy routes, same message format as today) | state machine refusal |
| `ALREADY_COMPLETED` | 409 | completion replay with a different `clientRequestId` |
| `GEOFENCE_FAILED` | 422 | extra: `{distanceM, radiusM}` |
| `GEOFENCE_NO_GPS` | 422 | completion proof has no GPS but the incident has coordinates |
| `GPS_ACCURACY_LOW` | 422 | extra: `{accuracy, maxAccuracy}` |
| `NOT_PENDING_VERIFICATION` / `VERIFICATION_WINDOW_CLOSED` | 409 | citizen verify/reopen refused |
| `CAPTURE_TOKEN_INVALID` | 409 | token missing when `enforce` requires it for an attested claim, unknown, used, expired, wrong user/purpose/target |
| `BBOX_INVALID` / `VIEWPORT_TOO_LARGE` | 422 | viewport query refused |
| `CURSOR_INVALID` | 400 | |
| `AI_QUEUE_FULL` | 429 | |

**Rate-limit tiers** (`middleware/rateLimits.js`, express-rate-limit 7, `standardHeaders:'draft-7'`, `legacyHeaders:false`; every limit is an env var in §8; all limiters `skip` when `NODE_ENV==='test'` unless `RATE_LIMIT_TEST=true`). Custom `keyGenerator`s must use `req.ip` only (never raw `X-Forwarded-For`); `app.set('trust proxy', …)` is configured from `TRUST_PROXY`.

| Tier | Window | Max | Key | Applied to |
|---|---|---|---|---|
| `api` | 15 min | 1000 | IP | whole `/api` (replaces the old `/api/auth` blanket limiter) |
| `login` | 15 min | 10 | `ip + '|' + lowercased body.email`, `skipSuccessfulRequests` | `POST /auth/login` |
| `register` | 60 min | 10 | IP | `POST /auth/register` |
| `refresh` | 15 min | 60 | IP | `POST /auth/refresh` |
| `upload` | 60 min | 20 | user id | `POST /reports`, `POST /reports/:id/verify` (reopen with photo) |
| `completion` | 60 min | 30 | user id | `POST /collector/tasks/:id/complete`, `POST /collector/incidents/:id/complete` |
| `ai` | 60 min | 30 | user id | `POST /ai/classify`, `POST /ai/jobs` |
| `geo` | 1 min | 60 | user id | `GET /geo/reverse` |
| `captureToken` | 60 min | 60 | user id | `POST /capture/token` (P3) |
| `ingest` | 1 min | 120 | `String(body.binId).toUpperCase()` (fallback IP) | `POST /bins/ingest` |
| `publicRead` | 1 min | 60 | IP | `GET /public/stats`, `GET /public/sla` |
| `reopen` | 24 h | 10 | user id | `POST /reports/:id/verify` when `action=reopen` |

Per-user limiters run **after** `protect` (so `req.user.id` exists); IP limiters run before.

### 3.1 Authentication (P1)

Cookie `eco_rt`: `HttpOnly; Path=/api/auth; SameSite=<COOKIE_SAMESITE|Lax>; Secure=<COOKIE_SECURE>; Max-Age=<REFRESH_TOKEN_DAYS days>; Domain=<COOKIE_DOMAIN if set>`. Raw value = `crypto.randomBytes(32).toString('base64url')`.
Access token = `jwt.sign({ id, tv: user.tokenVersion }, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN /* default 15m */ })`.

| Method Path | Auth | Request | Success | Errors |
|---|---|---|---|---|
| `POST /auth/register` (modify) | - | unchanged | **201** `{ token, user }` + sets `eco_rt` | 409/422/429 as today |
| `POST /auth/login` (modify) | - | unchanged | `{ token, user }` + sets `eco_rt`. Missing-user path must still run one dummy `bcrypt.compare` against a constant hash so timing does not reveal account existence. | 401 `Incorrect email or password`, 403 deactivated, 429 |
| `POST /auth/refresh` (new) | cookie | no body. `originGuard` first. | `{ token, user }`, rotates cookie | 401 `REFRESH_INVALID`/`REFRESH_REUSED`/`REFRESH_RACE` (cookie cleared except RACE), 403 `ORIGIN_FORBIDDEN`, 403 if user deactivated |
| `POST /auth/logout` (new) | cookie optional | none | `{ ok: true }`; revokes the presented token's **family**; clears cookie. Always succeeds (even with no/invalid cookie). `originGuard` first. | 403 `ORIGIN_FORBIDDEN` |
| `POST /auth/logout-all` (new) | any | none | `{ ok: true }`; `RefreshToken.updateMany({user, revokedAt:null}, {revokedAt: now})`, `user.tokenVersion += 1`, `disconnectUser(user.id)`; clears cookie | |
| `GET /auth/me` (unchanged) | any | | `{ user }` | |
| `PATCH /auth/profile` (modify) | any | `name?`, `phone?`, `address?` (length-capped via schema), `password?` + **`currentPassword`** (required iff `password` present; compare with `matchPassword`; load user with `+password`) | `{ user }`; **when password changed:** also `{ token }` (new access token, new `tv`), `tokenVersion += 1`, all refresh tokens revoked, a new `eco_rt` issued for the current session, `disconnectUser` for other sockets | 422 missing/short password, **403 `Current password is incorrect`** |

Server rules:
- `protect` additionally rejects when `(payload.tv ?? 0) !== user.tokenVersion` (`401 Session expired`). Tokens issued before P1 carry no `tv` and are accepted while `tokenVersion === 0`, until their own 7-day expiry. To force-expire them immediately rotate `JWT_SECRET`.
- `authController.setActive` (admin deactivate) additionally: revoke the user's refresh tokens, `tokenVersion += 1`, `disconnectUser(id)`.
- `originGuard`: if `req.headers.origin` is present it must be in `env.CLIENT_URL` (list, trimmed); otherwise `403 ORIGIN_FORBIDDEN`. Absent `Origin` is allowed (non-browser clients are not a CSRF vector).
- Refresh rotation algorithm: §4.1.

### 3.2 Reports and uploads (P1, P2, P3)

| Method Path | Auth | Change |
|---|---|---|
| `POST /reports` *multipart* | citizen | **Route chain becomes** `authorize('citizen'), rateLimits.upload, upload.single('photo'), imageGuard, reports.createReport`. Fields unchanged; **P3 adds** `captureToken?`, `clientRequestId?` (UUID). Success **201** `{ report }` unchanged shape; `report.capture.flags` always present; `report.incident` (P2) = incident id; `report.status` may be `Approved` when auto-triaged. **P3 replay:** same `(citizen, clientRequestId)` → **200** `{ report, replayed: true }`. Errors: 400 missing photo / bad capture time (unchanged), 415 `INVALID_IMAGE`, 409 `CAPTURE_TOKEN_INVALID`. |
| `GET /reports/mine` | citizen | **P3:** `?limit&cursor&status` → `{ reports, nextCursor }`. Before P3: `.limit(200)` cap, same shape. |
| `GET /reports/:id` | any (owner-checked) | **P1:** collectors receive `citizen` populated with `name phone` only (no `email`). **P2:** adds `incident` (id) and, when present, `verification`, `completionHistory`. Access rules unchanged. |
| `POST /ai/classify` *multipart* | citizen | chain `authorize('citizen'), rateLimits.ai, upload.single('image'), imageGuard, reports.classify`. Behaviour unchanged. |
| `GET /geo/reverse` | any | add `rateLimits.geo` (P1). **P4:** cache-first (§7.4). |

`imageGuard` (middleware, §4.3) mutates `req.file`: `buffer` ← re-encoded JPEG, `mimetype` ← `'image/jpeg'`, `size`, plus `req.file.sha256` (of the original bytes) and `req.file.meta = { width, height, bytes, mime }`. Controllers then build `photo = { ...(await storeImage(req.file, folder)), sha256: req.file.sha256, ...req.file.meta }`. `storage.js` itself needs **no** change except being fed the processed file (its `EXT['image/jpeg']` already yields `.jpg`).

### 3.3 Smart bins (P1)

| Method Path | Auth | Request | Success | Errors |
|---|---|---|---|---|
| `POST /bins/ingest` (modify) | device key | header `x-device-key`; body `{ binId: string, fillPercentage: number\|numeric string }`. `rateLimits.ingest` | `{ bin }` (unchanged) | 401 `DEVICE_KEY_INVALID` (unknown/revoked/mismatched key, or legacy key when disabled), 422 `fillPercentage must be 0-100` (**now also rejects `null`, `''`, `[]`, booleans, objects**), 429 |
| `POST /bins/:id/rotate-key` (new) | admin | none | `{ key, prefix, rotatedAt }`; **plaintext `key` is returned exactly once** | 404 |
| `POST /bins/:id/revoke-key` (new) | admin | none | `{ ok: true }` | 404 |
| `GET /bins` (unchanged route) | admin, collector | | each bin now also has `geo`, `apiKeyPrefix`, `apiKeyRevokedAt`, `fault` | |
| `POST /bins`, `/bins/:id/assign`, `/bins/:id/empty`, `/bins/simulate` | unchanged | **P1 hardening:** `createBin` coerces with `num()` and rejects NaN lat/lng with 422; `assign` validates `oid(collectorId)`. | | |

Ingest algorithm and key format: §4.6.

### 3.4 Admin: reports and incidents (P1 fixes, P2 features)

**Existing routes, modified in place**

| Method Path | Change |
|---|---|
| `GET /admin/reports` | **P1:** every filter value goes through `oneOf`/`csvIn`/`str` (kills operator injection); `q` regex is escaped (existing) **and length-capped to 40**. **P2:** `status`, `category`, `priority` accept comma lists (`status=Approved,Reopened`). **P3:** `limit`, `cursor` → adds `nextCursor`. Response key `reports` unchanged. |
| `PATCH /admin/reports/:id/review` | **P1:** decisions `review/approve/reject` allowed **only** when `status ∈ {Pending, Under Review}` (else `400` + `code INVALID_TRANSITION`, message `A <status> complaint can no longer be reviewed`; this matches what the UI already offers). **P2:** delegates to `workflow` (§5.2); response `{ report }` unchanged. |
| `PATCH /admin/reports/:id/assign` | **P1:** `collectorId` through `oid()`. **P2:** delegates to `workflow.assignIncident`; assigns the whole incident; response `{ report }` (refreshed). |
| `PATCH /admin/users/:id/active` | **P1:** also revokes sessions and disconnects sockets when deactivating (§3.1). |
| `PATCH /admin/pickups/:id` | **P1:** `status` validated against the enum (422), terminal states `Completed`/`Cancelled` cannot be left (400), `scheduledDate` must parse. **P2:** notifies the newly assigned collector. |
| `GET /admin/analytics` | **P2:** `totals` gains `pendingVerification`, `reopened`; `activeCollections` unchanged definition. **P3:** `points` capped at 200 and documented deprecated (use `/map/*`). Existing keys kept. |
| `GET /admin/system` | adds `scheduler: { enabled, lastSweepAt }`, `geocodeWorker: { enabled }`, `captureTokenMode`, `aiQueue: { running, queued }` as each phase lands. |

**New routes (P2)** in `ops.js`, all `authorize('admin')`:

| Method Path | Request | Success | Errors |
|---|---|---|---|
| `GET /admin/incidents` | `status`(csv) `priority`(csv) `category`(csv) `unassigned=true` `slaState=ok\|warning\|breached` `q`(code prefix) · P3 `limit`,`cursor` | `{ incidents: [IncidentView], nextCursor }` (P2: `limit` default 100, no cursor, `nextCursor: null`) | 422 bad enum |
| `GET /admin/incidents/:id` | | `{ incident: IncidentView, reports: [ReportView] }` (reports populated `citizen: name phone`) | 404 |
| `PATCH /admin/incidents/:id/review` | `{ decision: 'review'\|'approve'\|'reject', reason?, priority? }` same rules as the report review, applied to all member reports | `{ incident }` | 400/409 `INVALID_TRANSITION`, 422 |
| `PATCH /admin/incidents/:id/assign` | `{ collectorId }` | `{ incident }` | 404 collector, 409 `INVALID_TRANSITION` |

`IncidentView` = the `Incident` document minus `reporters`, plus `sla.state` (`ok` < `SLA_WARN_FRACTION` of window elapsed ≤ `warning` < due ≤ `breached`; computed, not stored) and populated `assignedCollector: {name, phone}`.

### 3.5 Collector (P2, P3)

| Method Path | Request | Success | Errors |
|---|---|---|---|
| `GET /collector/tasks` (existing) | unchanged; **P1** `.limit(200)`; **P3** `limit`,`cursor` | `{ tasks, nextCursor }` (report-level, unchanged items) | |
| `PATCH /collector/tasks/:id/status` (existing, `:id` = report id) | `{ taskStatus: 'Accepted'\|'In Progress' }` | `{ task }` (the report) | 400 + `code INVALID_TRANSITION` (legacy status kept). **P2:** applies atomically to the whole incident. |
| `POST /collector/tasks/:id/complete` *multipart* (existing) | chain `authorize('collector'), rateLimits.completion, upload.single('photo'), imageGuard`; fields: capture fields, `notes?`, **P3** `captureToken?`, `clientRequestId?`, `offlineQueued?` (`'true'` when replayed from the offline outbox) | `{ task }` (the report) | 400 not started / no photo, 415, 422 `GEOFENCE_*`/`GPS_ACCURACY_LOW`, 409 `ALREADY_COMPLETED`/`CAPTURE_TOKEN_INVALID`. **P2:** delegates to `completionService` (§5.5). Replay with the same `clientRequestId` after success → **200** `{ task, replayed: true }`. |
| `POST /collector/incidents/:id/complete` *multipart* (new) | identical fields/chain | `{ incident, task }` | identical |
| `GET /collector/queue?lat&lng` (new) | `lat,lng` optional (both or neither; invalid → 422) | `{ generatedAt, origin, items, ungeolocated }`: shape below | |
| `GET /collector/route?lat&lng&max` (new) | `lat,lng` **required**; `max` int 1..`ROUTE_MAX_STOPS` (default 10) | `{ origin, stops, legs, gpxPath }` below | 422 |
| `GET /collector/route.gpx?lat&lng&max` (new) | same | `200 application/gpx+xml`, `Content-Disposition: attachment; filename="ecotrack-route.gpx"` | 422 |
| `GET /collector/pickups` (new) | `status?` ∈ `Approved,Scheduled` (default both) | `{ pickups }` (assigned to me, `citizen: name phone`, newest first, `.limit(100)`) | |
| `PATCH /collector/pickups/:id/complete` (new) | `{ notes? ≤500 }` | `{ pickup }`; allowed only when `assignedCollector==me` and `status==='Scheduled'` (atomic `findOneAndUpdate`), sets `status:'Completed'`, `completedAt`, `completedBy`, `completionNotes`; notifies citizen | 404 not mine, 409 `INVALID_TRANSITION` |

Queue item shape (`type:'incident'`):
```json
{ "type":"incident","id":"<incidentId>","code":"INC-…","primaryReportId":"<oldest member report id>",
  "title":"Plastic · 3 reports","category":"Plastic","priority":"High","priorityScore":54,
  "status":"Assigned","taskStatus":"Accepted","lat":18.4386,"lng":79.1288,"address":"…","distanceM":420,
  "reportCount":3,"reopenCount":0,"sla":{"dueAt":"…","state":"warning"} }
```
`type:'bin'`: `{ type:'bin', id:<SmartBin _id>, code:<binId>, title, priority, priorityScore, fillPercentage, lat, lng, address, distanceM, sla:null }`. Bin eligibility: `assignedCollector==me`, `fillPercentage >= 80`, `fault.state==='none'`. Bin score = `(fill>=90 ? 30 : 20) + (fill - 80)`.
`distanceM` is `null` when `lat/lng` were not supplied (then sort is by `priorityScore` only). `ungeolocated` holds assigned incidents with `geoMissing:true`.

Route response:
```json
{ "origin":{"lat":18.44,"lng":79.12},
  "stops":[{"seq":1,"type":"incident","id":"…","code":"INC-…","lat":…,"lng":…,"address":"…","priority":"High"}],
  "legs":[{"stopSeqs":[1,2,3,4],"googleMapsUrl":"https://www.google.com/maps/dir/?api=1&origin=…&destination=…&waypoints=…%7C…&travelmode=driving"}],
  "gpxPath":"/api/collector/route.gpx?lat=…&lng=…&max=…" }
```
Leg rule (verified against Google Maps URLs docs: pipe-separated waypoints, **max 3 on mobile browsers / 9 elsewhere**, URL ≤ 2,048 chars): each leg has ≤ 1 destination + ≤ 3 waypoints (≤ 4 stops); leg 1's origin is the collector's position, leg *k*'s origin is leg *k-1*'s destination. Coordinates are `lat,lng` with `encodeURIComponent` (so `,` → `%2C`) and joined with the literal `%7C`. The GPX route is the OSM-ecosystem export (opens in OsmAnd/Organic Maps etc.). Do **not** build osm.org directions URLs (multi-waypoint support unverified).

### 3.6 Citizen verification (P2)

`POST /reports/:id/verify` — `authorize('citizen')`, *multipart* (photo optional). Chain: `authorize('citizen'), rateLimits.upload, upload.single('photo'), imageGuard-if-file, reports.verify`. (`imageGuard` must no-op when `req.file` is absent.)

| Field | Rules |
|---|---|
| `action` | `confirm` \| `reopen` (422 otherwise) |
| `reason` | required for `reopen`, 10–500 chars |
| `photo` | optional, `reopen` only |

Rules: caller must own the report (else 403 as `getReport`); report `status` must be `Pending Verification` (else 409 `NOT_PENDING_VERIFICATION`); `now <= incident.verification.dueAt` (else 409 `VERIFICATION_WINDOW_CLOSED`). `reopen` additionally passes `rateLimits.reopen`. Success `{ report }`. Semantics: §5.6.

### 3.7 Capture tokens (P3)

| Method Path | Auth | Request | Success | Errors |
|---|---|---|---|---|
| `POST /capture/token` | citizen, collector | `{ purpose: 'report'\|'completion', targetId?: <reportId>, mode?: 'standard'\|'field' }`. Citizen ⇒ `purpose='report'`, no `targetId`, mode `standard`. Collector ⇒ `purpose='completion'`, `targetId` required and must be assigned to them with `taskStatus` ∈ `Accepted`/`In Progress`; `mode:'field'` allowed (TTL `CAPTURE_TOKEN_FIELD_TTL_HOURS`). | **201** `{ captureToken, issuedAt, expiresAt, ttlSeconds }` (raw token returned once) | 403 role/purpose mismatch, 404 task not mine, 422, 429 |

Lifecycle and consumption rules: §4.2.

### 3.8 Pagination (P3)
Cursor pagination is added **additively** to: `GET /reports/mine`, `GET /admin/reports`, `GET /collector/tasks`, `GET /admin/incidents`, `GET /notifications` (keeps `unread`). Defaults: `limit=PAGE_DEFAULT_LIMIT` (50), max 200. Existing consumers that pass nothing still receive an array under the same key (now capped at 50 instead of unbounded/300), plus `nextCursor`. The client pages that list these gain a **Load more** button (§6.4).

### 3.9 Map viewport (P3)

All three: `GET /map/incidents`, `GET /map/reports`, `GET /map/bins`. Roles: incidents = admin + collector (collector scope forced to `assignedCollector=me` and `status ∈ {Assigned, In Progress}`); reports = admin; bins = admin + collector (collector scope `assignedCollector=me`).
Query: `bbox=w,s,e,n` (required, four finite numbers; lng∈[-180,180], lat∈[-90,90], `s<n`), `limit` (default `MAP_PAGE_LIMIT`=200, max 500), `cursor`, plus optional `status`/`category`/`priority` (csv through `csvIn`).
Constraints: `n-s ≤ MAP_MAX_SPAN_DEGREES` and (`e-w` normalised) ≤ same, else `422 VIEWPORT_TOO_LARGE`.
Filter (exactly this, uses the `2dsphere` index):
```js
{ geo: { $geoWithin: { $geometry: { type: 'Polygon', coordinates: [[[w,s],[e,s],[e,n],[w,n],[w,s]]] } } } }
// antimeridian (w > e): { $or: [ polygon(w,s,180,n), polygon(-180,s,e,n) ] }
```
Do **not** use `$box` (legacy planar shape, not served by the 2dsphere index).
Response `{ items: [{ id, lat, lng, title, subtitle, color?, status, priority, … }], truncated, nextCursor }`; `truncated` is `true` when more than `limit` match. Items are sorted `{createdAt:-1,_id:-1}` (bins: `{fillPercentage:-1,_id:-1}` with a cursor on `(fill,_id)`; simplest compliant implementation: bins are always returned in one page capped at `limit` with `truncated`).

### 3.10 AI and geocoding (P4)

| Method Path | Auth | Request | Success | Errors |
|---|---|---|---|---|
| `POST /ai/jobs` *multipart* | citizen | `image`, `demo?` ; chain like `/ai/classify` | **202** `{ jobId, status:'queued', queuePosition }` | 415, 429 `AI_QUEUE_FULL`, 429 `RATE_LIMITED` |
| `GET /ai/jobs/:id` | citizen (owner) | | `{ jobId, status:'queued'\|'running'\|'done'\|'failed', result?, error?, demoAvailable? }` | 404 unknown/expired (TTL `AI_JOB_TTL_SECONDS`) |
| `POST /ai/classify` | unchanged, still synchronous | | | |
| `GET /geo/reverse?lat&lng` | any | unchanged inputs | `{ available, address, area }` **plus** `cached: boolean` and, on a miss that did not resolve within `GEOCODE_INLINE_WAIT_MS`, `{ available:false, address:null, area:null, pending:true, key }` | 400 |

### 3.11 Public (P4)

| Method Path | Auth | Success |
|---|---|---|
| `GET /public/stats` (existing) | - | shape unchanged; **P1** adds `rateLimits.publicRead` and an in-process 60 s memo. |
| `GET /public/sla` (new) | - | `Cache-Control: public, max-age=<PUBLIC_CACHE_SECONDS>`; body in §5.8. No auth, no PII, GET only. |

### 3.12 Route policy table (source of truth for the RBAC deny-matrix test)

`tests/helpers/routeMatrix.js` must contain exactly these entries (extend it in the phase that adds a route). `P` = public, `D` = device key, `A` = any authenticated.

| Route | Policy | Route | Policy |
|---|---|---|---|
| `GET /health` | P | `POST /bins` | admin |
| `GET /public/stats` | P | `POST /bins/simulate` | admin |
| `GET /public/sla` (P4) | P | `POST /bins/:id/assign` | admin |
| `POST /auth/register` | P | `POST /bins/:id/empty` | admin, collector |
| `POST /auth/login` | P | `POST /bins/:id/rotate-key` (P1) | admin |
| `POST /auth/refresh` (P1) | P (cookie) | `POST /bins/:id/revoke-key` (P1) | admin |
| `POST /auth/logout` (P1) | P (cookie) | `GET /admin/users` | admin |
| `POST /bins/ingest` | D | `PATCH /admin/users/:id/active` | admin |
| `GET /auth/me` | A | `GET /admin/collectors` | admin |
| `POST /auth/logout-all` (P1) | A | `POST /admin/collectors` | admin |
| `PATCH /auth/profile` | A | `GET /admin/reports` | admin |
| `GET /notifications` | A | `PATCH /admin/reports/:id/review` | admin |
| `PATCH /notifications/read-all` | A | `PATCH /admin/reports/:id/assign` | admin |
| `PATCH /notifications/:id/read` | A | `GET /admin/analytics` | admin |
| `GET /geo/reverse` | A | `GET /admin/pickups` | admin |
| `GET /ai/status` | A | `PATCH /admin/pickups/:id` | admin |
| `POST /ai/classify` | citizen | `GET /admin/system` | admin |
| `POST /ai/jobs` (P4) | citizen | `GET /admin/incidents` (P2) | admin |
| `GET /ai/jobs/:id` (P4) | citizen | `GET /admin/incidents/:id` (P2) | admin |
| `POST /reports` | citizen | `PATCH /admin/incidents/:id/review` (P2) | admin |
| `GET /reports/mine` | citizen | `PATCH /admin/incidents/:id/assign` (P2) | admin |
| `GET /reports/:id` | A (owner-checked) | `GET /collector/queue` (P2) | collector |
| `POST /reports/:id/verify` (P2) | citizen | `GET /collector/route` (P2) | collector |
| `POST /pickups` | citizen | `GET /collector/route.gpx` (P2) | collector |
| `GET /pickups/mine` | citizen | `GET /collector/pickups` (P2) | collector |
| `GET /collector/tasks` | collector | `PATCH /collector/pickups/:id/complete` (P2) | collector |
| `PATCH /collector/tasks/:id/status` | collector | `POST /collector/incidents/:id/complete` (P2) | collector |
| `POST /collector/tasks/:id/complete` | collector | `POST /capture/token` (P3) | citizen, collector |
| `GET /bins` | admin, collector | `GET /map/incidents` (P3) | admin, collector |
| `GET /map/reports` (P3) | admin | `GET /map/bins` (P3) | admin, collector |


---

## 4. Security and anti-spoofing flows

### 4.1 HTTP-only rotating refresh tokens (P1): `services/tokenService.js`
Functions: `signAccessToken(user)`, `issueRefresh(res, user, req, family?)`, `rotateRefresh(req, res)`, `revokeFamily(family)`, `revokeAllForUser(userId)`, `clearRefreshCookie(res)`, `sha256Hex(s)`.

```
rotateRefresh(req, res):
  raw = req.cookies.eco_rt                       // cookie-parser mounted in app.js
  if !raw → 401 REFRESH_INVALID
  h = sha256Hex(raw); now = new Date()
  doc = RefreshToken.findOneAndUpdate({ tokenHash:h, revokedAt:null, expiresAt:{ $gt: now } }, { $set:{ revokedAt: now } })   // ATOMIC claim; returns the pre-update doc
  if doc:
     user = User.findById(doc.user)
     if !user || !user.isActive → revokeFamily(doc.family); clear cookie; 403/401
     newRaw = randomBytes(32).base64url ; created = RefreshToken.create({ user, tokenHash: sha256Hex(newRaw), family: doc.family, expiresAt: now + REFRESH_TOKEN_DAYS, ip: req.ip, userAgent: ua.slice(0,200) })
     RefreshToken.updateOne({ _id: doc._id }, { replacedBy: created._id })
     set cookie(newRaw); return { token: signAccessToken(user), user }
  old = RefreshToken.findOne({ tokenHash: h })
  if !old                                  → clear cookie; 401 REFRESH_INVALID
  if old.revokedAt && old.replacedBy && now - old.revokedAt <= REFRESH_REUSE_GRACE_SECONDS*1000
                                           → 401 REFRESH_RACE            (two tabs/in-flight requests; do NOT revoke, do NOT clear cookie)
  if old.revokedAt                         → revokeFamily(old.family); clear cookie; 401 REFRESH_REUSED   (theft signal)
  else                                     → clear cookie; 401 REFRESH_INVALID  (expired)
```
Cookie flags per §3.1. CSRF: `SameSite` + `originGuard` (Origin allow-list) on `refresh` and `logout`. `cookie-parser` is mounted in `app.js` before routes (no secret, no signed cookies).
Client behaviour: §6.1.

### 4.2 Single-use CaptureToken lifecycle (P3): `services/captureService.js`
Purpose: stop **replay and back-dating** of evidence submissions and force every "verified" claim to pass through a server-issued, single-use, time-boxed nonce. **It does not prove the image came from a camera**; a scripted client can still call the token route. Document this honestly in README and in the UI copy ("verified = captured in the app flow").

**Issue** (`POST /capture/token`): `raw = randomBytes(32).base64url`; store `sha256(raw)`; `ttl = purpose==='completion' && mode==='field' ? CAPTURE_TOKEN_FIELD_TTL_HOURS*3600 : CAPTURE_TOKEN_TTL_SECONDS`. Completion tokens are bound to `target` (a report assigned to the caller, `taskStatus ∈ {Accepted, In Progress}`) and `incident`.
**Client timing:** a report token is requested when the camera opens (not at shutter). A collector's `field` token is requested when the task detail page opens while online (and stored in IndexedDB, §6.5).

**Consume** (`consumeToken({ raw, userId, purpose, targetId, capturedAt, offlineQueued, now })`), called by `createReport` and `completionService` **after** cheap validation and **before** persisting:
```
tok = CaptureToken.findOneAndUpdate(
  { tokenHash: sha256(raw), user: userId, purpose, usedAt: null, expiresAt: { $gt: now }, ...(purpose==='completion' && { target: targetId }) },
  { $set: { usedAt: now } }, { new: true })                                   // ATOMIC: exactly one concurrent request wins
if !tok:
   if offlineQueued → return { attested:false, trust:'offline-queued', flags:['offline-queued','token-expired'] }   // accepted, never "verified"
   else throw httpError(409, 'Capture session expired or already used. Retake the photo.', 'CAPTURE_TOKEN_INVALID')
// time-window binding
if !( tok.issuedAt - SKEW <= capturedAt <= now + SKEW )                       // SKEW = CAPTURE_CLOCK_SKEW_SECONDS
   return { attested:false, trust:'unattested', flags:['capture-outside-token-window'], tokenId: tok._id }
return { attested:true, trust:'attested', flags: offlineQueued ? ['offline-queued'] : [], tokenId: tok._id }
```
Outcomes on the saved document (`capture.trust`, `capture.tokenId`, `capture.flags`):
| Situation | `trust` | `verified` |
|---|---|---|
| valid token, GPS, live camera, no blocking flags | `attested` | **true** |
| no token supplied | `unattested` + flag `no-token` | false (mode `enforce`) / unchanged legacy value (mode `report-only`) |
| token invalid/used/expired, not offline-queued | request rejected 409 | n/a |
| token invalid/expired **and** `offlineQueued=true` | `offline-queued` + `token-expired` | false |
| valid token but `capturedAt` outside window | `unattested` + `capture-outside-token-window` | false |

Single-use proof: two simultaneous submissions with the same token → exactly one succeeds, the other gets 409 (the QA workflow tests this with `Promise.all`). `verified` rule becomes `parsed.verified && attested && !blockingFlags`.
Rollout switch: `CAPTURE_TOKEN_MODE=enforce|report-only` (default `enforce`; `report-only` only records `no-token`).

### 4.3 `sharp` re-encoding and safe local serving (P1): `middleware/imageGuard.js` + `services/imageService.js`
Order on every upload route: `upload.single(field)` (cheap MIME gate, size 8 MB, files 1; **add** `fields: 30, fieldSize: 20*1024, parts: 40` to `middleware/upload.js` limits) → `imageGuard` → controller.

```
imageGuard(req,res,next):
  if !req.file → next()
  original = req.file.buffer; sha = sha256Hex(original)
  try:
    img  = sharp(original, { limitInputPixels: IMAGE_MAX_PIXELS /*40e6*/, failOn: 'error' })
    meta = await img.metadata()
    if !['jpeg','png','webp'].includes(meta.format) || (meta.pages || 1) > 1 → throw      // rejects SVG/GIF/TIFF/HEIF/animated
    out = await img.rotate()                                     // apply EXIF orientation, then metadata is dropped (sharp default)
                   .resize({ width: IMAGE_MAX_EDGE, height: IMAGE_MAX_EDGE, fit: 'inside', withoutEnlargement: true })
                   .flatten({ background: '#ffffff' })           // alpha → white, output is always opaque JPEG
                   .jpeg({ quality: IMAGE_JPEG_QUALITY, mozjpeg: true })
                   .toBuffer({ resolveWithObject: true })
  catch → next(httpError(415, 'File is not a valid JPEG, PNG or WebP image', 'INVALID_IMAGE'))
  req.file.buffer = out.data; req.file.mimetype = 'image/jpeg'; req.file.size = out.data.length
  req.file.sha256 = sha; req.file.meta = { width: out.info.width, height: out.info.height, bytes: out.data.length, mime: 'image/jpeg' }
  next()
```
Consequences (all intended): EXIF/GPS/ICC/XMP stripped; embedded payloads/polyglot tails removed because the output is freshly encoded; stored extension is always `.jpg`; Cloudinary receives the cleaned buffer too. README's "original photo stored untouched" line is **replaced** (P1-T12) with the truthful statement; `sha256` identifies the *uploaded* bytes.

Safe local serving, `app.js` replaces the single `app.use('/uploads', express.static(...))` line with:
```js
const UPLOADS = path.join(__dirname, 'uploads');
app.use('/uploads', (req, res, next) => {
  if (!/^\/[0-9a-f-]{36}\.(jpe?g|png|webp)$/i.test(req.path)) return next(httpError(404, 'Not found'));   // allow-list names we generate
  res.set({ 'Content-Security-Policy': "default-src 'none'; sandbox", 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'inline', 'Cross-Origin-Resource-Policy': 'cross-origin' });
  next();
}, express.static(UPLOADS, { dotfiles: 'deny', index: false, redirect: false, maxAge: '365d', immutable: true }));
```
(`httpError` imported from `utils/helpers.js`.) Honest residual risk to document: `/uploads` (and Cloudinary URLs) remain **unauthenticated**, protected only by 122-bit UUID names, because `<img>` tags cannot send a Bearer header. EXIF GPS is gone, so a leaked URL reveals only the pixels. Signed/expiring URLs are an explicit **non-goal**.
`uploads/` is git-ignored (P1-T1).

### 4.4 Capture flags, SHA-256 duplicate check, impossible travel (P1): `services/captureService.js → evaluateCapture`
`createReport` (and, P2, completion) calls `evaluateCapture({ userId, role, capture, sha256, now, offlineQueued })` → `{ flags, duplicateOf }`.

Flag vocabulary (`capture.flags`, strings, additive): `duplicate-image`, `duplicate-image-other-user`, `impossible-travel`, `low-accuracy`, `stale-capture`, `no-token`, `offline-queued`, `token-expired`, `capture-outside-token-window` (P3), `geofence-skipped` (P2).
**Blocking flags** (force `verified=false`): `duplicate-image`, `duplicate-image-other-user`, `impossible-travel`, `stale-capture`.
- **Duplicate:** `WasteReport.findOne({ 'photo.sha256': sha }).select('citizen').lean()` (sparse index). Same `citizen` → `duplicate-image`; different → `duplicate-image-other-user`. **Never auto-reject**: the report is stored and the flag shown to admins. (Exact-hash only: client-side compression (P3) means the same *file* resubmitted is caught, a re-photograph is not. A perceptual hash is a documented non-goal.)
- **Impossible travel:** only when the new capture has GPS. `prev = WasteReport.findOne({ citizen, 'capture.lat': { $ne: null } }).sort('-createdAt').select('capture createdAt').lean()` (collectors, P2: `Incident.findOne({ 'completion.by': userId }).sort('-completion.completedAt')`). `tPrev = prev.capture.capturedAt || prev.createdAt`, `tNow = capture.capturedAt || now`, `dtH = max(|tNow − tPrev|/3.6e6, 1/3600)`. If `dtH*60 <= IMPOSSIBLE_TRAVEL_WINDOW_MINUTES`, `distKm >= 1` and `distKm/dtH > IMPOSSIBLE_TRAVEL_KMH` → flag.
- **low-accuracy:** `capture.accuracy > 100` (m). **stale-capture:** `source==='live-camera'`, `!offlineQueued`, and `now − capturedAt > STALE_CAPTURE_MINUTES*60000`.
`capture.verified = parsed.verified && !flags.some(blocking)` (P3 adds `&& attested`).
`parseCapture` (existing) is **not modified**; the controller post-processes its result.

### 4.5 Per-bin hashed API keys and oscillation fault detection (P1): `services/deviceKeyService.js`, `services/faultService.js`
**Key:** `ecb_` + `randomBytes(24).base64url` (≈ 36 chars). Store `apiKeyHash = sha256Hex(key)`, `apiKeyPrefix = key.slice(0,12)`; rotating overwrites hash, sets `apiKeyRotatedAt`, clears `apiKeyRevokedAt`. Revoking sets `apiKeyRevokedAt = now` (hash kept so replays map to the same 401).
**Ingest:**
```
presented = req.get('x-device-key'); if !presented → 401 DEVICE_KEY_INVALID
bin = SmartBin.findOne({ apiKeyHash: sha256Hex(presented), apiKeyRevokedAt: null }).select('+apiKeyHash')    // hash equality via index; presented key is never compared in cleartext
if bin:  if String(body.binId||'').toUpperCase() !== bin.binId → 401 DEVICE_KEY_INVALID   // same message, key is bound to its bin
else if env.LEGACY_DEVICE_KEY_ENABLED && process.env.DEVICE_API_KEY && safeEqual(presented, process.env.DEVICE_API_KEY):
       bin = SmartBin.findOne({ binId: upper(body.binId) }); if !bin → 404 'Unknown binId'; warn once: "legacy DEVICE_API_KEY in use"
else → 401 DEVICE_KEY_INVALID
v = num(body.fillPercentage); if !Number.isFinite(v) || v<0 || v>100 → 422 'fillPercentage must be 0-100'
bin.isSimulated = false; bin.apiKeyLastUsedAt = now; return { bin: await applyReading(bin, v) }
```
`safeEqual(a,b)` = `crypto.timingSafeEqual(sha256(a), sha256(b))` (equal-length digests). Message is identical for all failures (`Invalid device key`).
**Oscillation fault (`faultService.record(bin, v)`, called from `binService.applyReading`, skipped when `bin.isSimulated`):**
```
readings = (await SmartBin.findById(bin._id).select('+recentReadings').lean()).recentReadings ; push {v, at: now}; keep last 12
window  = readings within BIN_OSC_WINDOW_MINUTES (30) of now
deltas  = consecutive differences; significant = deltas with |d| >= BIN_OSC_DELTA (15)
reversals = count of adjacent significant deltas with opposite sign
if reversals >= BIN_OSC_FLIPS (3)  → state 'oscillating', reason `${reversals} reversals ≥ ${delta} pts within ${window} min`
clear when the last 6 readings contain 0 reversals
persist with SmartBin.updateOne({_id}, { $set: { recentReadings } }); set bin.fault in memory (saved by applyReading's existing bin.save())
```
A genuine emptying is one large drop followed by slow growth ⇒ ≤ 1 reversal ⇒ never faulty. While `fault.state==='oscillating'`: `applyReading` **skips the 80/90 % admin notifications**, the bin is excluded from the collector queue, admins get one `bin_fault` notification on the transition and a `bin:fault` socket event.
`applyReading` surgical diff: (1) `await faultService.record(bin, bin.fillPercentage)` before the existing `await bin.save()`; (2) wrap the existing two-branch alert `if/else` in `if (bin.fault?.state !== 'oscillating')`; (3) after save, when the fault state changed, notify + emit. Nothing else in the function changes.

### 4.6 Rate-limit tiers: see §3.0.
Implementation notes: `rateLimits.js` exports `{ api, login, register, refresh, upload, completion, ai, geo, captureToken, ingest, publicRead, reopen }`. Handler returns `res.status(429).json({ message: 'Too many requests, please try again later', code: 'RATE_LIMITED' })`. `app.js`: `app.set('trust proxy', TRUST_PROXY)` where `TRUST_PROXY` is `false` (default), an integer hop count, or a comma list; never `true` in production docs. Behind a proxy without this setting, express-rate-limit 7 logs a validation warning and every client shares the proxy IP bucket. This is the failure mode to avoid.

---

## 5. Operational workflows (P2, SLA cron P2, public view P4)

### 5.1 State machine: `services/workflow.js`
Statuses apply to **Incident and Report** alike. Allowed transitions (anything else → `409 INVALID_TRANSITION`, or `400` on the two legacy routes):

| From | To | Who / how |
|---|---|---|
| Pending | Under Review, Approved, Rejected | admin review; triage may auto-approve |
| Under Review | Approved, Rejected | admin review |
| Approved | Assigned; Rejected* | admin assign; *incident-level reject only |
| Assigned | Assigned (reassign), In Progress; Rejected* | admin assign; collector start (requires `taskStatus ∈ {Assigned, Accepted}`) |
| In Progress | Pending Verification | collector completion (geofenced) |
| Pending Verification | Completed, Reopened | citizen confirm/auto-close; citizen reopen |
| Reopened | Assigned; Rejected* | admin assign; *incident-level reject |
| Completed, Rejected | none (terminal) | |

Primitives (all state changes MUST go through these; no controller may `.save()` a status change after P2):
```js
transitionIncident(id, { from, to, set = {}, unset = {}, extraFilter = {}, note, by })
  // Incident.findOneAndUpdate({ _id:id, status:{ $in: from }, ...extraFilter },
  //   { $set:{ status: to, ...set }, ...(Object.keys(unset).length && { $unset: unset }), $push:{ statusHistory:{ status: to, note, by, at: new Date() } } }, { new: true })
  // null result → throw httpError(409, `Cannot move from ${...} to ${to}`, 'INVALID_TRANSITION')
syncReports(incidentId, { fromStatuses, to, set = {}, unset = {}, note, by })
  // WasteReport.updateMany({ incident: incidentId, status:{ $in: fromStatuses } }, { $set:{ status: to, ...set }, $push:{ statusHistory:{...} } })
```
Collector steps: `Assigned → Accepted` changes `taskStatus` only (guard `taskStatus:'Assigned'`); `→ In Progress` is `transitionIncident({from:['Assigned'], extraFilter:{ assignedCollector: me, taskStatus:{ $in:['Assigned','Accepted'] } }, to:'In Progress', set:{ taskStatus:'In Progress' }})` then `syncReports`. Reassign is `transitionIncident({ from:['Approved','Assigned','Reopened'], extraFilter:{ taskStatus:{ $ne:'In Progress' } }, to:'Assigned', set:{ assignedCollector, taskStatus:'Assigned' } })`. These guards are what fix the audited races (reassign-vs-start, double completion).
**Invariant (checked by QA):** for every incident in status ≥ `Approved` (excluding `Rejected`), every non-`Rejected` member report has the **same status** as the incident. `reconcileSweep` in the scheduler repairs drift (logs a count when it changes anything).

### 5.2 Review and assignment (legacy report routes delegate)
- `reviewReport(reportId, decision, reason, priority)`: load report, require `status ∈ {Pending, Under Review}` (400 + `INVALID_TRANSITION` otherwise). `approve` → `approveIncident(report.incident)` which transitions the incident `Pending|Under Review → Approved` and `syncReports` all member reports in `Pending|Under Review`. `review` → `Under Review` likewise. `reject` (reason required) → the **report** becomes `Rejected` (`$pull` from `incident.reports`, recompute counts/centroid; if the incident has no remaining reports it becomes `Rejected`). Priority override: `max`-free explicit set (`priority` from the admin wins), applied to the incident. Notifications identical to today (`complaint_approved` / `complaint_rejected`).
- `assignReport(reportId, collectorId)` → `assignIncident(report.incident, collector)`: validates active collector, transitions per §5.1, sets `taskStatus:'Assigned'` and `assignedCollector` on incident **and every member report**, notifies the collector once (`collector_assigned`, link `/collector/tasks/<primaryReportId>`) and each distinct citizen (`collector_assigned`). Emits `queue:update` to the collector (and the previous collector with `reason:'unassigned'`).
- Admin incident routes call the same functions with the incident id.

### 5.3 Geospatial clustering: `services/incidentService.js → attachReport`
Called by `createReport` right after `WasteReport.create` (inside try/catch: on failure `console.error`, set `report.triage.notes=['clustering-failed']`, leave `incident` unset; `scheduler` retries reports with no incident older than 1 min. Never swallow silently, never fail the citizen's request for it).
```
if !report.geo → incident = Incident.create({ category, geoMissing:true, reports:[id], reporters:[citizen], firstReportAt: report.createdAt, ... }); done
for attempt in 1..3:
  cand = Incident.findOne({
     category: report.category, status: { $in: CLUSTERABLE }, reportCount: { $lt: 200 },
     firstReportAt: { $gte: now - CLUSTER_WINDOW_DAYS*86400000 },
     geo: { $nearSphere: { $geometry: report.geo, $maxDistance: CLUSTER_RADIUS_M } }     // nearest first, metres
  }).lean()
  if !cand → break
  n = cand.reportCount; [lng0, lat0] = cand.geo.coordinates; isNewReporter = !cand.reporters.some(eq citizen)
  centroid = [ (lng0*n + lng)/(n+1), (lat0*n + lat)/(n+1) ]                       // arithmetic mean is exact enough inside 75 m
  upd = Incident.findOneAndUpdate(
     { _id: cand._id, reportCount: n, status: { $in: CLUSTERABLE } },              // optimistic concurrency: fails if anything changed meanwhile
     { $set: { 'geo.coordinates': centroid, lastReportAt: now, ...(report.capture.verified && {}) },
       $addToSet: { reports: report._id, reporters: report.citizen },
       $inc: { reportCount: 1, reporterCount: isNewReporter ? 1 : 0, verifiedReportCount: report.capture.verified ? 1 : 0 } }, { new: true })
  if upd → WasteReport.updateOne({ _id: report._id }, { incident: upd._id, status: statusForJoiner(upd.status), ...(taskFields) }); return upd
  // else retry the search
create new Incident (geo = report.geo, firstReportAt = report.createdAt, sla.startAt = firstReportAt, sla.dueAt = startAt + slaHours(priority), status 'Pending')
```
`statusForJoiner`: joining an `Approved|Assigned|Reopened` incident → the report takes the incident's status (and, when `Assigned`, `assignedCollector`/`taskStatus` of the incident); joining `Pending|Under Review` → `Pending`. A report is **never** attached to an `In Progress` / `Pending Verification` / `Completed` incident (they are not in `CLUSTERABLE`), it starts a new incident. Known limitation (documented): two simultaneous first reports at one spot may create two incidents; no auto-merge in scope.
Query plans must use the `incidents.geo` 2dsphere index (QA runs `explain`).

### 5.4 Auto-triage and priority: `services/triageService.js`
After attach (and after every join) call `evaluate(incident, report)`:
1. **Priority raises (never lowers):** `reportCount >= 5 → High`; `reportCount >= 2 → at least Medium`; `category ∈ {Organic, Mixed Waste} && reportCount >= 3 → High`. If priority rose and the incident is still `Pending|Under Review|Approved|Assigned`, `sla.dueAt = min(sla.dueAt, sla.startAt + slaHours(newPriority))`.
2. **Approval rules** (only when incident `status==='Pending'` and **no member report has a blocking flag**):
   - **R1 trusted-verified:** `report.capture.verified === true` and the citizen has ≥ `TRIAGE_MIN_TRUSTED_REPORTS` (2) earlier reports in `{Approved, Assigned, In Progress, Pending Verification, Completed}` and **zero** `Rejected` in the last 90 days → `approveIncident` with note `Auto-approved (R1 trusted-verified)`.
   - **R2 corroborated:** `reporterCount >= TRIAGE_CLUSTER_MIN_REPORTERS` (3) and `verifiedReportCount >= 2` → `approveIncident` with note `Auto-approved (R2 corroborated)`.
3. Otherwise `triage = { rule:'manual', autoApproved:false, notes:[reasons] }` and the incident waits for an admin.
**Never auto-reject.** Auto-approval writes `statusHistory` with `by` undefined and the rule in `note`, and sends the same notifications as a manual approval.
**Priority score** (stored, recomputed on every attach/transition and by the sweep):
```
base = { Low:10, Medium:20, High:30 }[priority]
score = base + min(reportCount-1,5)*3 + min(reporterCount-1,5)*2 + reopenCount*15 + 15*clamp((now - sla.startAt)/(sla.dueAt - sla.startAt), 0, 2)
```
`slaHours(priority) = SLA_HOURS_HIGH|MEDIUM|LOW` (24/72/168).

### 5.5 Collector priority queue and route export: `services/queueService.js`
**Queue:** with coordinates
```js
Incident.aggregate([
  { $geoNear: { near: { type: 'Point', coordinates: [lng, lat] }, distanceField: 'distanceM', spherical: true,
                query: { assignedCollector: new mongoose.Types.ObjectId(req.user.id), status: { $in: ['Assigned', 'In Progress'] } } } },
  { $sort: { priorityScore: -1, distanceM: 1 } }, { $limit: 100 },
  { $project: { code:1, category:1, priority:1, priorityScore:1, status:1, taskStatus:1, geo:1, address:1, reportCount:1, reopenCount:1, sla:1, reports: { $slice: ['$reports', 1] }, distanceM:1 } },
]);
```
**Aggregation does not auto-cast** string ids: the `new ObjectId(...)` above is mandatory. `$geoNear` must be the first stage and the collection must have exactly one geo index (true here; otherwise add `key: 'geo'`). Without `lat,lng`: `Incident.find(query).sort({ priorityScore: -1 }).limit(100)`. Bins: same pattern on `SmartBin` with `query:{ assignedCollector, fillPercentage:{ $gte:80 }, 'fault.state':'none' }`. Merge both lists, re-sort by `priorityScore desc, distanceM asc`. `primaryReportId` = oldest member (`reports[0]` after `$slice`). `ungeolocated` = `Incident.find({ assignedCollector: me, status in [...], geoMissing: true })`.
**Route:** take the top `max` queue items that have coordinates, order them with a greedy nearest-neighbour walk from the origin (`utils/geo.js → orderNearest(origin, stops)`; O(n²), n ≤ 10), assign `seq`, chunk into legs per §3.5, build URLs. GPX 1.1 body: `<gpx version="1.1" creator="EcoTrack" xmlns="http://www.topografix.com/GPX/1/1">` with `<metadata><name>EcoTrack route</name><time>ISO</time></metadata>`, one `<wpt lat lon><name>seq. code</name><desc>address</desc></wpt>` per stop and one `<rte>` with `<rtept>` in order. All text is XML-escaped (`& < > " '`).

### 5.6 Geofenced completion, 24 h verification, reopen: `services/completionService.js`
`complete({ collector, reportId | incidentId, file, body })`:
```
1  load incident (via report.incident or id); require assignedCollector==collector, status 'In Progress', taskStatus 'In Progress'
   idempotency: if incident.completion?.clientRequestId && == body.clientRequestId → return existing (replayed:true)
   else if incident.status !== 'In Progress' → 409 ALREADY_COMPLETED (when status ∈ {Pending Verification, Completed}) / INVALID_TRANSITION
2  parsed = parseCapture(body); require file; require parsed.source==='live-camera' unless incident.geoMissing
3  geofence (skip entirely when incident.geoMissing → completion.geofence={checked:false,reason:'incident-has-no-gps'}, flag 'geofence-skipped'):
      if parsed.lat==null → 422 GEOFENCE_NO_GPS
      if parsed.accuracy > GEOFENCE_MAX_ACCURACY_M (100) → 422 GPS_ACCURACY_LOW {accuracy,maxAccuracy}
      d = haversineMeters(parsed, incident.geo) ; radius = COMPLETION_GEOFENCE_METERS (150) + min(parsed.accuracy||0, GEOFENCE_ACCURACY_BONUS_M (50))
      if d > radius → 422 GEOFENCE_FAILED {distanceM: round(d), radiusM: radius}
4  evaluateCapture(...) flags (role collector, travel vs previous completion) ; P3: consumeToken(purpose 'completion', target = reportId, offlineQueued)
5  photo = storeImage(file,'completion') + sha256/meta
6  now; verification.dueAt = now + VERIFY_WINDOW_HOURS (24h)
   incident = transitionIncident({ from:['In Progress'], extraFilter:{ assignedCollector: collector.id }, to:'Pending Verification',
       set:{ taskStatus:'Completed', completion:{ photo, capture, notes, completedAt: now, by: collector.id, clientRequestId, geofence:{checked,passed:true,distanceM,radiusM} },
             'verification.dueAt': dueAt, 'sla.resolvedAt': now }, note: capture.verified ? 'Proof uploaded (live camera + GPS, within geofence)' : 'Proof uploaded (unverified capture, within geofence)', by })
   syncReports(incident._id, { fromStatuses:['In Progress'], to:'Pending Verification', set:{ taskStatus:'Completed', completion: <same object>, 'verification.dueAt': dueAt }, ... })
7  notify each distinct reporter (type 'verification_requested', link /citizen/complaints/<their report id>, message "Collected. Please confirm within 24 h"), notifyAdmins ('collection_completed'), emit report:update / incident:update
```
(Step 6 is the single atomic gate: two concurrent completions → one wins, the other gets 409. `Collector.completedCount` is **not** incremented here.)

**Confirm / reopen** (`POST /reports/:id/verify`): citizen must be a member reporter (`incident.reporters` contains them) *and* own the report in the URL.
- `confirm`: `Incident.updateOne({_id, status:'Pending Verification'}, { $addToSet:{ 'verification.confirmedBy': me } })`; if `confirmedBy` now covers **every** `reporters` entry → `finalize(incident, 'confirmed')`.
- `reopen` (any reporter, immediately): `transitionIncident({ from:['Pending Verification'], to:'Reopened', extraFilter:{ 'verification.dueAt': { $gte: now } }, set:{ reopenCount: +1 via $inc, priority: bump(priority), assignedCollector: null, 'verification.resolution':'reopened', 'verification.resolvedAt': now, 'verification.reopenReason': reason, 'verification.reopenedBy': me, 'verification.reopenPhoto'?: photo, 'sla.startAt': now, 'sla.dueAt': now + SLA_REOPEN_HOURS, 'sla.cycle': +1, 'sla.escalationLevel': 0, needsAdminReview: reopenCount+1 > MAX_REOPENS }, unset:{ taskStatus:'', completion:'', 'sla.resolvedAt':'', 'sla.breachedAt':'' } })`; push the old `completion` (+`reopenedAt`, `reopenReason`) onto `completionHistory` (incident and each member report); `syncReports(... to 'Reopened', unset taskStatus/assignedCollector/completion)`; notify admins (`incident_reopened`, high-visibility), the previous collector, the other reporters; emit `queue:update {reason:'unassigned'}` to the previous collector. Reopened incidents appear in the admin assign list (`status=Approved,Reopened`).
- `finalize(incident, resolution)`: `transitionIncident({ from:['Pending Verification'], to:'Completed', set:{ 'verification.resolution': resolution, 'verification.resolvedAt': now } })`; `syncReports → Completed`; `Collector.updateOne({ user: assignedCollector }, { $inc:{ completedCount: 1 } })`; notify citizens (`collection_completed`) and the collector; emit updates.
- Auto-close: scheduler job `verificationSweep` finalizes `Pending Verification` incidents with `verification.dueAt <= now` as `auto-closed`.

### 5.7 SLA escalation (`services/slaService.js`, `services/scheduler.js`, `node-cron`)
`startScheduler()` (called from `server.js` after `initSocket`, only when `ENABLE_SCHEDULER=true`): `cron.schedule(env.SCHEDULER_CRON /* '*/10 * * * *' */, runAll)` where `runAll` runs sequentially with a re-entrancy guard (`if (running) return`): `slaSweep`, `verificationSweep`, `clusterRepairSweep`, `reconcileSweep`; records `lastSweepAt` for `/admin/system`. Every function takes `now = new Date()` so tests inject time. All state changes use guarded `findOneAndUpdate`, so running on several instances is safe (at-most-once per transition).
```
slaSweep(now): for inc of Incident.find({ status:{ $in: OPEN }, 'sla.dueAt':{ $ne:null } }).sort('sla.dueAt').limit(2000):
   window = dueAt - startAt ; elapsed = now - startAt
   level = now >= dueAt + SLA_CRITICAL_EXTRA_HOURS*3.6e6 ? 3 : now >= dueAt ? 2 : elapsed >= SLA_WARN_FRACTION*window ? 1 : 0
   if level > inc.sla.escalationLevel:
      doc = Incident.findOneAndUpdate({ _id, status:{ $in: OPEN }, 'sla.escalationLevel':{ $lt: level } },
              { $set:{ 'sla.escalationLevel': level, 'sla.lastEscalatedAt': now, ...(level>=2 && !inc.sla.breachedAt && { 'sla.breachedAt': now }),
                       ...(level===2 && { priority: bump(inc.priority) }), ...(level===3 && { priority:'High', needsAdminReview:true }) } }, { new:true })
      if doc: notify + emit 'sla:escalated'   // exactly-once per level
   bulk-update priorityScore for every candidate
```
Level meanings and recipients: 1 `warning` → admins; 2 `breached` → admins + assigned collector; 3 `critical` → all admins, `needsAdminReview`. SLA clock stops at `sla.resolvedAt` (collector completion) and restarts on reopen (§5.6).
`clusterRepairSweep`: reports older than 1 min with no `incident` and status not `Rejected` → `attachReport`.

### 5.8 Public read-only SLA dashboard (P4): `controllers/publicController.js → slaSummary`
In-process memo for `PUBLIC_CACHE_SECONDS`. Window `SLA_PUBLIC_WINDOW_DAYS` (30). Percentiles computed in Node by nearest-rank from `Incident.find({ 'sla.resolvedAt': { $gte: since } }).select('sla category priority reopenCount').lean().limit(5000)` (no `$percentile`, so MongoDB 5.0 suffices).
```json
{ "generatedAt":"…","windowDays":30,
  "totals":{ "reportsReceived":0,"incidentsOpened":0,"incidentsResolved":0,"openNow":0,"openBreached":0 },
  "resolution":{ "medianHours":0,"p90Hours":0,"slaComplianceRate":0.0,"reopenRate":0.0 },
  "slaTargetsHours":{ "High":24,"Medium":72,"Low":168 },
  "openByAge":[{"bucket":"<24h","count":0},{"bucket":"1-3d","count":0},{"bucket":"3-7d","count":0},{"bucket":">7d","count":0}],
  "byCategory":[{"name":"Plastic","resolved":0,"medianHours":0,"complianceRate":0.0}],
  "byPriority":[{"name":"High","resolved":0,"medianHours":0,"complianceRate":0.0}],
  "byArea":[{"name":"…","opened":0,"resolved":0}],
  "weekly":[{"weekStart":"2026-12-14","opened":0,"resolved":0}],
  "suppressed":0 }
```
`complianceRate` = share of resolved incidents with `sla.resolvedAt <= sla.dueAt`. Any category/priority/area group with fewer than `PUBLIC_MIN_GROUP_SIZE` (5) incidents is **omitted** and counted in `suppressed` (k-anonymity; no coordinates, photos, names, IDs or free text are ever returned). Rate limited by `publicRead`; GET only.

### 5.9 Collector pickup view (P2)
Controller `collectorController` gains `listPickups`/`completePickup` (new exports, no edits to existing ones); routes in `ops.js`. `completePickup` is one guarded `findOneAndUpdate({ _id, assignedCollector: me, status:'Scheduled' }, {...})`; `null` → 404 if not mine else 409. Pickups have no coordinates, so **no geofence** applies (documented limitation; they are address-based).


---

## 6. Client and field resilience

Client conventions to match: function components with default export, `.jsx`, Tailwind utility classes plus the existing component classes (`card`, `btn-primary`, `btn-ghost`, `btn-sm`, `input`, `label`, `page`), `useFetch(url, params)`, `api` (axios), `errMsg`, `toast` from `react-hot-toast`, icons from `lucide-react`, dense one-liner style. No TypeScript, no new UI library, no CSS files other than `index.css`.

### 6.1 Auth client (P1). Seam files: `services/api.js`, `context/AuthContext.jsx`, `context/NotificationContext.jsx`, `pages/shared/Profile.jsx`
- `api.js`: keep `API_URL`, `api`, `errMsg`, default export. Add `withCredentials: true`; module-level `accessToken` with exported `getAccessToken()`/`setAccessToken(t)`; request interceptor sets `Authorization` from memory (no `localStorage`).
- **401 handling:** on a 401 from any URL except `/auth/login`, `/auth/register`, `/auth/refresh`, `/auth/logout`: run `refreshAccessToken()` (**single-flight**: one shared promise in the tab, wrapped in `navigator.locks.request('eco-refresh', …)` when available so several tabs serialise), then retry the original request once (`config._retried = true`). On `REFRESH_RACE` wait 600 ms and retry the refresh once. On `REFRESH_INVALID`/`REFRESH_REUSED`: `setAccessToken(null)`, remove `eco_session`/`eco_user`, `window.dispatchEvent(new Event('eco:logout'))` and reject. **No `window.location.href` redirect** (it would drop IndexedDB-pending UI state and breaks offline use). `AuthContext` listens for `eco:logout`, calls `setUser(null)`; `ProtectedRoute` already redirects.
- **A request that fails with no `error.response` (network error) never logs the user out.**
- `AuthContext.jsx`: initial `loading = localStorage.getItem('eco_session') === '1'`. On mount: `localStorage.removeItem('eco_token')` (legacy key, one-time forced re-login), then if `eco_session` is set → `api.post('/auth/refresh')` → `setAccessToken(data.token); setUser(data.user)`; if that fails **without a response** → `setUser(JSON.parse(localStorage.eco_user))` (cached `{_id,name,email,role}` only, no token) so the offline shell stays usable; if it fails **with** a response → clear session. `authenticate()` stores `eco_session='1'`, `eco_user`, calls `setAccessToken(data.token)`. `logout()` calls `api.post('/auth/logout').catch(()=>{})`, clears memory/`localStorage` keys, and (P3) wipes IndexedDB for the user. Exported hook/values (`useAuth`, `user`, `loading`, `setUser`, `login`, `register`, `logout`) unchanged.
- `NotificationContext.jsx`: `io(API_URL, { withCredentials: true, auth: (cb) => cb({ token: getAccessToken() }) })`; on `connect_error` with message `Unauthorized`, call `refreshAccessToken().then(() => s.connect())` at most once per 10 s. Existing `notification` handler untouched; `useRealtime()` shape unchanged.
- `Profile.jsx`: add a `currentPassword` input shown only when the new-password field is non-empty and send it; if the response contains `token`, call `setAccessToken(data.token)`.
- Deployment note (README): the refresh cookie works out of the box for `localhost:5173 → localhost:5000` (same site). In production serve client and API under the same registrable domain (or proxy `/api` through the client origin). Cross-site setups need `COOKIE_SAMESITE=none` + `COOKIE_SECURE=true` and still fail on browsers that block third-party cookies (Safari).

### 6.2 `<canvas>` compression (P3): `client/src/utils/imageCompress.js`
```js
export async function compressImage(source, { maxEdge = 1600, quality = 0.82, minQuality = 0.6, targetBytes = 500 * 1024 } = {})
// source: Blob/File, or an HTMLVideoElement (frame grab). Returns { blob, width, height, bytes, quality, compressed }
```
Spec:
1. Decode: `Blob` → `createImageBitmap(blob, { imageOrientation: 'from-image' })` (fallback: `Image` + object URL, which honours EXIF in current browsers); video → use `videoWidth/videoHeight` directly.
2. `scale = Math.min(1, maxEdge / Math.max(w, h))`; canvas size `Math.round(w*scale) × Math.round(h*scale)`; `OffscreenCanvas` when available else `document.createElement('canvas')`; `imageSmoothingQuality = 'high'`.
3. Encode loop: `toBlob('image/jpeg', q)` starting at `quality`; while `blob.size > targetBytes && q > minQuality` → `q -= 0.07`. Stop at `minQuality` even if still larger (the server cap is 8 MB).
4. Always `bitmap.close?.()` and set `canvas.width = canvas.height = 0` to release memory (mobile Safari canvas budget).
5. If `toBlob` returns `null` or throws → return the **original** blob with `compressed:false` (never block a submission on compression).
6. Pure bandwidth optimisation. The server re-encodes everything and trusts nothing from the client.
Used in: `useLiveCapture.snap` (replace the full-resolution `canvas.width = v.videoWidth` block with a call that draws the frame at the scaled size) and `useGalleryFile` (async; keep the original filename; show a spinner state while compressing). If the compressed gallery file is still > 8 MB show a toast and refuse.

### 6.3 Capture hook changes (P3): `hooks/useLiveCapture.js` (surgical)
- Accept an options object: `useLiveCapture({ tokenRequest })` where `tokenRequest` is `null` or `{ purpose, targetId?, mode? }`. When the camera reaches `ready`, fire `api.post('/capture/token', tokenRequest)` (non-blocking), keep `captureToken` in a ref, expose it on `capture` (`capture.captureToken`). A failed token request leaves it `null` (submission still allowed, `unattested`).
- **GPS before the shutter:** when the camera is ready start `navigator.geolocation.watchPosition(…, { enableHighAccuracy: true, maximumAge: 0 })`, keeping the latest fix in a ref; at `snap`, use the fix if it is ≤ 20 s old, else `getCurrentPosition` as today. `clearWatch` in `stop()`.
- **Fix stale state bug:** record `locationPermission` from the geolocation error code read at the moment of failure (store in a ref), not from the captured `locState` closure.
- `appendCapture(fd, c)`: also append `captureToken` (when present) and `clientRequestId` (when passed in `c.clientRequestId`) and `offlineQueued='true'` (when `c.offlineQueued`).

### 6.4 Cursor pagination and viewport maps (P3)
**Pagination UI.** New `hooks/useCursorList.js`: `useCursorList(url, params, itemsKey)` → `{ items, loading, loadingMore, error, hasMore, loadMore, reload }`. It requests `{ ...params, limit: 50 }`, appends pages by `cursor = nextCursor`, resets on param change. Apply to: citizen `Complaints.jsx`, admin `Complaints.jsx`, admin `Incidents.jsx`, collector `Tasks.jsx` `TaskList`. Each gets a **Load more** `btn-ghost` below the list (hidden when `!hasMore`). `useFetch` stays for everything else.
**`MapView.jsx` (surgical):** add props `fit = true` and `onViewportChange`. `Fit` runs only when `fit` is true. Add a tiny inner component using `useMapEvents({ moveend, zoomend })` that calls `onViewportChange({ bbox: [w,s,e,n], zoom })` (bbox normalised: if `e - w >= 360` → `[-180,…,180]`; else wrap `w`/`e` into [-180,180]; clamp lat to [-90,90]). Defaults keep every existing call site unchanged.
**`components/ViewportMap.jsx` (new):** props `{ endpoint, params, toMarker, height, minZoom = Number(import.meta.env.VITE_MAP_MIN_ZOOM) || 11 }`. Debounce viewport changes 400 ms; cancel the in-flight request with `AbortController` on every new viewport; below `minZoom` render a "Zoom in to load items" overlay and **do not fetch**; keep the previous markers visible while loading; when the response has `truncated: true` show a "Showing N of many, zoom in or Load more" chip with a Load more button that follows `nextCursor`; map `422 VIEWPORT_TOO_LARGE` to the same overlay. It renders `<MapView fit={false} onViewportChange={…} markers={…} />` with an initial `center/zoom` from the first fit (pass-through prop `initialBounds` optional).
**Where:** replace the `points`-fed `MapView` in `pages/admin/Analytics.jsx` (line 22) with `<ViewportMap endpoint="/map/reports" …/>`; add `ViewportMap endpoint="/map/incidents"` to the new admin `Incidents.jsx`. `pages/admin/Bins.jsx`, collector pages and `ComplaintDetail` keep plain `MapView` (small, bounded data).
Boundary behaviours the QA workflow tests: bbox crossing the antimeridian, `e<=w` after normalisation, `s>=n`, NaN, span > `MAP_MAX_SPAN_DEGREES`, `limit=0/-1/501`, cursor from a different endpoint, exactly `limit` matches (`truncated:false`) vs `limit+1` (`truncated:true`).

### 6.5 PWA and offline completion queue (P3)
**Deps:** `vite-plugin-pwa` (devDependency). Nothing else.
`client/vite.config.js` (surgical: add the plugin to `plugins`):
```js
VitePWA({
  registerType: 'autoUpdate',
  manifest: { name: 'EcoTrack', short_name: 'EcoTrack', start_url: '/', scope: '/', display: 'standalone', theme_color: '#16A34A', background_color: '#F8FAFC',
    icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }] },
  workbox: {
    globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
    navigateFallback: '/index.html', navigateFallbackDenylist: [/^\/api\//, /^\/uploads\//, /^\/socket\.io\//],
    runtimeCaching: [
      { urlPattern: /^https:\/\/[abc]\.tile\.openstreetmap\.org\//, handler: 'CacheFirst', options: { cacheName: 'osm-tiles', expiration: { maxEntries: 300, maxAgeSeconds: 7 * 86400 }, cacheableResponse: { statuses: [0, 200] } } },
      { urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\//, handler: 'StaleWhileRevalidate', options: { cacheName: 'fonts', expiration: { maxEntries: 20 } } },
    ],
  },
})
```
Rules: the service worker **never caches `/api`, `/uploads` or `/socket.io`** (authenticated data must not outlive the session or leak between users on a shared device). OSM tiles are cached opportunistically as the user browses (no bulk prefetch, per the OSM tile policy). Icons: `client/public/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png` generated once by `ecotrack/server/scripts/make-pwa-icons.js` using the already-installed `sharp` from an inline SVG (eco-green `#16A34A` background, white recycle glyph/text), committed as binaries.

**IndexedDB layer:** `client/src/utils/offlineDb.js`, hand-written promise wrapper around `indexedDB` (no library). DB `ecotrack-offline`, version 1:
| Store | keyPath | Indexes | Record |
|---|---|---|---|
| `outbox` | `clientRequestId` | `status`, `userId`, `createdAt` | `{ clientRequestId, userId, kind:'completion', endpoint:'/collector/tasks/<reportId>/complete', fields:{ …capture fields, notes, captureToken?, offlineQueued:'true' }, photo: Blob, createdAt, attempts, nextAttemptAt, status:'queued'\|'syncing'\|'failed'\|'conflict', lastError, lastCode }` |
| `snapshots` | `key` | | `{ key:'tasks:<uid>'\|'queue:<uid>'\|'task:<uid>:<reportId>', data, savedAt }` |
| `tokens` | `targetId` | | `{ targetId, userId, captureToken, expiresAt }` (field tokens) |
API: `put(store, rec)`, `get(store, key)`, `del(store, key)`, `all(store)`, `byIndex(store, index, value)`, `wipeUser(userId)`, `wipeAll()`. Call `navigator.storage?.persist?.()` on the first enqueue. Hard cap `VITE_OUTBOX_MAX_ITEMS` (50): beyond it refuse with a toast. `wipeUser` runs on logout and on `eco:logout`; the logout handler in `DashboardLayout` first checks for pending outbox items and asks `window.confirm('N unsynced completion(s) will be lost. Log out anyway?')`.

**Read snapshots:** `useFetch(url, params, { snapshotKey })` (surgical, optional 3rd arg). On success it saves `{key, data, savedAt}`; on an error **without a response** and an existing snapshot it returns the snapshot as `data` with `stale: savedAt` instead of an error. Pass `snapshotKey` from collector `Tasks.jsx` (`tasks:<uid>`), `Queue.jsx` (`queue:<uid>`) and `TaskDetails.jsx` (`task:<uid>:<id>`). Pages show a small amber "Offline copy from <time>" chip when `stale` is set.

**Enqueue rule in `TaskDetails.complete()`** (surgical):
1. Generate `clientRequestId = crypto.randomUUID()` **before** the first attempt and send it on every attempt (so a request that reached the server but lost its response replays idempotently).
2. If `!navigator.onLine` → enqueue immediately. Else try the upload; if the failure has **no `error.response`** (network/timeout) → enqueue; any HTTP error → show the error as today.
3. Enqueue stores plain fields (not a `FormData`) plus the photo `Blob`; marks `offlineQueued:'true'` and includes the field `captureToken` read from the `tokens` store if present. Toast: "Saved offline, it will upload automatically."
4. Field token prefetch: when `TaskDetails` loads online with `taskStatus` `Accepted`/`In Progress`, `POST /capture/token {purpose:'completion', targetId, mode:'field'}` and store it in `tokens`.

**Sync engine:** `client/src/services/syncQueue.js` + `client/src/context/OfflineContext.jsx` (`OfflineProvider`, `useOffline()` → `{ online, items, queued, conflicts, syncNow, retry(id), discard(id) }`) + `client/src/components/OfflineBanner.jsx`.
- Triggers: `window 'online'`, `document 'visibilitychange'` (visible), after login, app start, and a 30 s interval while items exist. Single-flight with `navigator.locks.request('eco-outbox', { ifAvailable: true }, …)`. (Background Sync API is intentionally **not** used: uploads need an access token that can only be refreshed from a page context.)
- Process items **FIFO**, for the current `userId` only, whose `status ∈ {queued, failed-retriable}` and `nextAttemptAt <= now`. Build `FormData` (`photo` blob as `capture.jpg`, then fields) and POST through `api` (so the refresh interceptor applies).
- Outcomes:
| Result | Action |
|---|---|
| 2xx (including `replayed:true`) | delete record, toast "Completion for <code> uploaded", dispatch `window` event `eco:outbox-synced` `{ clientRequestId, endpoint }` (task pages reload on it) |
| no response / network error | `attempts++`, back-off, stay `queued` |
| 401 after the interceptor's refresh failed | pause the whole queue, **do not** count an attempt, resume after login |
| 408, 429 (honour `Retry-After` seconds), 5xx | `attempts++`, back-off, `queued` |
| 400, 409 (`ALREADY_COMPLETED`, `INVALID_TRANSITION`, `CAPTURE_TOKEN_INVALID`), 413, 415, 422 (`GEOFENCE_*`, `GPS_ACCURACY_LOW`) | **terminal** `status:'conflict'`, store `lastError`/`lastCode`, no automatic retry; banner shows the reason and a **Discard** button |
| `attempts >= 8` | `status:'failed'`; banner shows **Retry** (resets `attempts`, `nextAttemptAt=now`) and **Discard** |
- Back-off: `delay = min(3600 s, 5 s × 3^(attempts−1))` with ±20 % jitter ⇒ ≈ 5 s, 15 s, 45 s, 2 m 15 s, 6 m 45 s, 20 m, 1 h, 1 h.
- `OfflineBanner` (rendered once in `DashboardLayout` header): amber "Offline" pill when `!online`; "N pending upload(s) · Sync now" when `queued>0`; red chip for `conflicts` opening a small `Modal` listing items with reason + Discard. `OfflineProvider` is mounted in `main.jsx` between `AuthProvider` and `NotificationProvider`.
- Scope (explicit non-goals): citizen offline report creation, offline admin actions, background sync, caching API responses in the service worker.

---

## 7. Socket.IO events and async pipelines

### 7.1 Rooms and auth
Rooms are unchanged: `user:<userId>`, `role:<role>`. Handshake auth stays `socket.handshake.auth.token` (access JWT). P1 additions in `services/socket.js` (append only): the handshake rejects when `(payload.tv ?? 0) !== user.tokenVersion`; new exports `disconnectUser(userId)` → `io?.in('user:' + userId).disconnectSockets(true)` and `emitMany(rooms, event, payload)` → `io?.to(rooms).emit(event, payload)`. `disconnectUser` is called on deactivation, password change and `logout-all`.

### 7.2 Event catalogue (server → client)
| Event | Rooms | Payload | Status |
|---|---|---|---|
| `notification` | `user:<id>` | the `Notification` document | existing |
| `bin:update` | `role:admin`, `user:<assignedCollector>` | `SmartBin` JSON (now incl. `geo`, `fault`, `apiKeyPrefix`; never `apiKeyHash`/`recentReadings`) | existing, extended |
| `report:update` | `role:admin`, `user:<citizen>`, `user:<assignedCollector>` | `{ id, status?, taskStatus?, incident?, at }` | existing (`{id}` only), now emitted on **every** report status change; superset, existing consumers read `id` |
| `bin:fault` | `role:admin` | `{ id, binId, state:'oscillating'\|'none', reason, since }` | new P1 |
| `incident:update` | `role:admin`, `user:<assignedCollector>` | `{ id, code, status, taskStatus?, priority, priorityScore, reportCount, assignedCollector, sla:{ dueAt, state }, at }` | new P2 |
| `queue:update` | `user:<collector>` | `{ reason:'assigned'\|'unassigned'\|'reprioritized', incidentId, at }` | new P2 |
| `sla:escalated` | `role:admin` (+ `user:<assignedCollector>` for level ≥ 2) | `{ incidentId, code, level, levelName:'warning'\|'breached'\|'critical', dueAt, at }` | new P2 |
| `ai:result` | `user:<id>` | `{ jobId, status:'done'\|'failed', result?:{ category, confidence, mode, notice?, rawLabel? }, error?, demoAvailable? }` | new P4 |
| `geocode:resolved` | `user:<waiter>` | `{ key, lat, lng, address, area, available }` | new P4 |
Client → server events: **none** (the socket is receive-only, as today).
Listener obligations: admin `Dashboard.jsx`/`Incidents.jsx` → `incident:update`, `sla:escalated`, `bin:fault`; collector `Queue.jsx`/`Dashboard.jsx` → `queue:update`, `incident:update`; `ComplaintDetail.jsx` → `report:update` (reload when `payload.id` matches); `ReportWaste.jsx` → `ai:result`; `LiveCapture` address chip → `geocode:resolved`. Always `socket.off` in the effect cleanup (existing pattern).

### 7.3 Async AI classification (P4): `services/aiJobs.js`
In-process only (no broker). State: `Map<jobId, job>` + FIFO array; `AI_MAX_CONCURRENCY` (2) runners; `AI_QUEUE_MAX` (20) queued jobs (else `429 AI_QUEUE_FULL`); `AI_JOB_TTL_SECONDS` (600). `enqueue(userId, file, { demo })` keeps only the already re-encoded buffer (≤ a few hundred KB) and drops it as soon as the job ends. A runner calls the **unchanged** `classifyImage(file, { allowDemo: demo === true })`.
Rules that preserve the existing honesty guarantees: demo output exists **only** when the caller sent `demo=true`; a provider failure becomes `status:'failed'` with `demoAvailable:true` (the user must opt in); there is never a silent fallback. Completion emits `ai:result` to `user:<userId>`. A 60 s interval deletes expired jobs. Client (`ReportWaste.jsx`): `classify()` posts `/ai/jobs`, waits for the matching `ai:result`, and also polls `GET /ai/jobs/:id` every 1.5 s for ≤ 40 s as a fallback (socket down). The synchronous `/ai/classify` stays for compatibility and is not removed.
Process restart loses queued jobs: the client sees a 404 on poll and shows the existing retry UI. This is acceptable because classification is advisory.

### 7.4 Async Nominatim with `GeocodeCache` (P4): `services/geocodeWorker.js`, `services/geocode.js`
`services/geocode.js` gains `fetchReverse(lat, lng)` (same URL/headers as today but **throws** on network/HTTP errors and honours `GEOCODER_URL`); the existing `reverseGeocode` is rewritten as a thin wrapper that returns `{available:false,…}` on throw, so its behaviour is unchanged. New `reverseGeocodeCached({ lat, lng, userId, inlineWaitMs })`:
```
key = `${lat.toFixed(4)},${lng.toFixed(4)}` ; centre = Number(lat.toFixed(4)), Number(lng.toFixed(4))
doc = GeocodeCache.findOne({ key })
ok      → { available:true,  address, area, cached:true }
failed  → { available:false, address:null, area:null, cached:true }          // negative cache (10 min)
else    → upsert { status:'pending', nextAttemptAt: now, expiresAt: now+1h, $push waiters {$each:[userId],$slice:-20} }
          poll the doc every 250 ms for up to inlineWaitMs; resolved → return it ; else → { available:false, address:null, area:null, pending:true, key, cached:false }
```
**Worker** (`startGeocodeWorker()` called from `server.js` only when `GEOCODE_WORKER=true`; run it on exactly **one** instance because the Nominatim policy limit is 1 request/second for the *whole application*):
```
loop: reclaim stale locks: updateMany({ status:'processing', lockedUntil:{ $lt: now } }, { status:'pending' })
      doc = findOneAndUpdate({ status:'pending', nextAttemptAt:{ $lte: now } }, { $set:{ status:'processing', lockedUntil: now+30s }, $inc:{ attempts:1 } }, { sort:{ nextAttemptAt:1 }, new:true })
      none → sleep 1500
      try r = await fetchReverse(doc.lat, doc.lng) → ok: { status:'ok', address, area, expiresAt: now + GEOCODE_CACHE_TTL_DAYS }
      catch → attempts < 3 ? { status:'pending', nextAttemptAt: now + 30 s × attempts, lastError } : { status:'failed', expiresAt: now + 10 min }
      HTTP 403/429 from upstream → pause the whole worker: 60 s, doubling to 15 min, reset on success
      on final status: emit geocode:resolved to each waiter ;
         ids = WasteReport.find({ 'capture.geocodeKey': key, 'capture.addressPending': true }).distinct('_id') ;
         WasteReport.updateMany(same filter, { $set:{ 'capture.address': address||'', 'capture.area': area||'', 'capture.addressPending': false } }) ; emit report:update per id (citizen + admin rooms)
      enforce NOMINATIM_MIN_INTERVAL_MS (1100) between upstream calls
```
`createReport` (P4): when the capture has GPS but no address, **do not call Nominatim inline**; set `capture.geocodeKey`, `capture.addressPending = true`, upsert the cache doc with the citizen as waiter. The `GET /geo/reverse` route uses `reverseGeocodeCached`. Policy compliance checklist (QA verifies): identifying `GEOCODER_USER_AGENT` (production start-up warns if it is the default), results cached, one global request stream ≤ 1/s, no autocomplete/bulk use, provider swappable by `GEOCODER_URL` without a code change, OSM attribution already shown in `MapView`.

---

## 8. Environment variables: exact files

### 8.1 `ecotrack/server/.env.example` (create in **P1-T1** with all blocks; lines tagged `[P2]`, `[P3]`, `[P4]` stay commented until that phase's first task uncomments them)
```ini
# ---------- Core ----------
NODE_ENV=development
PORT=5000
MONGO_URI=mongodb://127.0.0.1:27017/ecotrack
# Comma-separated list of browser origins allowed by CORS, Socket.IO and the cookie Origin check
CLIENT_URL=http://localhost:5173
# Public base URL of this API (used to build local /uploads URLs)
SERVER_URL=http://localhost:5000
# false | <hop count, e.g. 1> | comma list of proxy IPs. Set the real hop count behind a reverse proxy or per-IP rate limits break.
TRUST_PROXY=false

# ---------- Auth ----------
# Generate: node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"   (>= 32 chars; the placeholder below is rejected in production)
JWT_SECRET=replace-with-a-long-random-string-min-32-chars
JWT_EXPIRES_IN=15m
REFRESH_TOKEN_DAYS=30
REFRESH_REUSE_GRACE_SECONDS=10
COOKIE_SECURE=false
# lax | strict | none   (none requires COOKIE_SECURE=true)
COOKIE_SAMESITE=lax
COOKIE_DOMAIN=

# ---------- Rate limits (requests per window; windows are fixed in code, see ARCHITECTURE section 3.0) ----------
RATE_API_MAX=1000
RATE_LOGIN_MAX=10
RATE_REGISTER_MAX=10
RATE_UPLOAD_MAX=20
RATE_COMPLETION_MAX=30
RATE_AI_MAX=30
RATE_GEO_MAX=60
RATE_INGEST_MAX=120
RATE_PUBLIC_MAX=60
RATE_REOPEN_MAX=10
# test only: set true to enforce limiters when NODE_ENV=test
RATE_LIMIT_TEST=false

# ---------- Uploads / images ----------
UPLOAD_MAX_BYTES=8388608
IMAGE_MAX_EDGE=1600
IMAGE_JPEG_QUALITY=82
IMAGE_MAX_PIXELS=40000000
# Leave empty for local ./uploads storage
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=

# ---------- AI classification ----------
# demo (default) | http
AI_PROVIDER=demo
AI_API_URL=
AI_API_KEY=
# [P4] AI_MAX_CONCURRENCY=2
# [P4] AI_QUEUE_MAX=20
# [P4] AI_JOB_TTL_SECONDS=600

# ---------- Smart bins ----------
SIMULATE_BINS=true
SIM_INTERVAL_MS=30000
# Legacy shared device key. Ignored unless LEGACY_DEVICE_KEY_ENABLED=true. Prefer per-bin keys (POST /api/bins/:id/rotate-key).
DEVICE_API_KEY=
LEGACY_DEVICE_KEY_ENABLED=false
BIN_OSC_DELTA=15
BIN_OSC_FLIPS=3
BIN_OSC_WINDOW_MINUTES=30

# ---------- Evidence integrity ----------
IMPOSSIBLE_TRAVEL_KMH=200
IMPOSSIBLE_TRAVEL_WINDOW_MINUTES=120
STALE_CAPTURE_MINUTES=30
CAPTURE_CLOCK_SKEW_SECONDS=120
# [P3] enforce | report-only
# [P3] CAPTURE_TOKEN_MODE=enforce
# [P3] CAPTURE_TOKEN_TTL_SECONDS=600
# [P3] CAPTURE_TOKEN_FIELD_TTL_HOURS=24

# ---------- Retention ----------
NOTIFICATION_TTL_DAYS=90

# ---------- Operations ----------
# [P2] CLUSTER_RADIUS_M=75
# [P2] CLUSTER_WINDOW_DAYS=14
# [P2] COMPLETION_GEOFENCE_METERS=150
# [P2] GEOFENCE_MAX_ACCURACY_M=100
# [P2] GEOFENCE_ACCURACY_BONUS_M=50
# [P2] VERIFY_WINDOW_HOURS=24
# [P2] MAX_REOPENS=2
# [P2] TRIAGE_MIN_TRUSTED_REPORTS=2
# [P2] TRIAGE_CLUSTER_MIN_REPORTERS=3
# [P2] ROUTE_MAX_STOPS=10
# [P2] SLA_HOURS_HIGH=24
# [P2] SLA_HOURS_MEDIUM=72
# [P2] SLA_HOURS_LOW=168
# [P2] SLA_REOPEN_HOURS=24
# [P2] SLA_WARN_FRACTION=0.75
# [P2] SLA_CRITICAL_EXTRA_HOURS=24
# [P2] ENABLE_SCHEDULER=true
# [P2] SCHEDULER_CRON=*/10 * * * *

# ---------- Maps / pagination ----------
# [P3] MAP_MAX_SPAN_DEGREES=20
# [P3] MAP_PAGE_LIMIT=200
# [P3] PAGE_DEFAULT_LIMIT=50
# [P3] PAGE_MAX_LIMIT=200

# ---------- Geocoding (Nominatim) ----------
# Identify your app per the Nominatim usage policy: "AppName/1.0 (contact@example.com)"
GEOCODER_USER_AGENT=EcoTrack/1.0 (student project)
# [P4] GEOCODER_URL=https://nominatim.openstreetmap.org
# [P4] GEOCODE_WORKER=true
# [P4] NOMINATIM_MIN_INTERVAL_MS=1100
# [P4] GEOCODE_CACHE_TTL_DAYS=30
# [P4] GEOCODE_INLINE_WAIT_MS=2500

# ---------- Public dashboard ----------
# [P4] SLA_PUBLIC_WINDOW_DAYS=30
# [P4] PUBLIC_CACHE_SECONDS=60
# [P4] PUBLIC_MIN_GROUP_SIZE=5
```
Notes: `.env` is git-ignored; only `.env.example` is committed. In tests (`NODE_ENV=test`) the harness injects `MONGO_URI`, `JWT_SECRET`, `ENABLE_SCHEDULER=false`, `GEOCODE_WORKER=false`, `SIMULATE_BINS=false` itself.

### 8.2 `ecotrack/client/.env.example` (create in **P1-T1**)
```ini
# Base URL of the EcoTrack API: no trailing slash, no /api suffix
VITE_API_URL=http://localhost:5000
# [P3] Minimum Leaflet zoom before viewport map queries are sent
# [P3] VITE_MAP_MIN_ZOOM=11
# [P3] Maximum offline completions kept in the IndexedDB outbox
# [P3] VITE_OUTBOX_MAX_ITEMS=50
```
(`VITE_API_URL` is the only client variable that exists today: `services/api.js`.)

---

## 9. Migration and compatibility

### 9.1 Scripts (idempotent, `--dry-run` supported, print a summary, exit non-zero on failure)
- `ecotrack/server/scripts/migrate-p1.js` (npm script `migrate:p1`): (1) `SmartBin.collection.updateMany({ geo: { $exists: false }, 'location.lat': { $type: 'number' } }, [{ $set: { geo: { type: 'Point', coordinates: ['$location.lng', '$location.lat'] } } }])` (native driver pipeline update, so no Mongoose timestamp side effects); (2) `Model.createIndexes()` for `SmartBin`, `WasteReport`, `Notification`, `User`, `RefreshToken` (**never `syncIndexes()`**, it drops indexes that are not in the schema); (3) if the `notifications` TTL index exists with a different `expireAfterSeconds`, run `collMod`.
- `ecotrack/server/scripts/migrate-p2.js` (`migrate:p2`): builds `Incident` documents for every report without `incident`, oldest first. `Pending|Under Review|Approved|Assigned` reports go through the normal `attachReport` (clustering); `In Progress` → singleton incident `In Progress` (+`taskStatus`, collector); `Completed` → singleton `Completed` with `completion` copied and `sla.resolvedAt = completion.completedAt`; `Rejected` → singleton `Rejected`. Copies `assignedCollector`, `priority`, `statusHistory`. SLA: `startAt = createdAt`, `dueAt = startAt + slaHours(priority)`. Run it **before** `ENABLE_SCHEDULER=true` in any non-empty database. Also `createIndexes()` for `Incident`, `PickupRequest`, `WasteReport`.
- `scripts/migrate-p3.js` / `migrate-p4.js`: `createIndexes()` only (`CaptureToken`, `WasteReport` idempotency index, `GeocodeCache`).
- `scripts/qa/*`: QA helpers described in the plan (`explain-geo.js`, `check-invariants.js`).

### 9.2 Intentional behaviour changes (all listed in the README release notes; none touch seed logins)
1. One forced re-login (legacy `eco_token` is dropped; access tokens are 15 min; refresh cookie is HttpOnly).
2. Hardware must be re-keyed with `rotate-key`; the old shared `DEVICE_API_KEY` stops working unless `LEGACY_DEVICE_KEY_ENABLED=true`.
3. Report review decisions only from `Pending`/`Under Review`; `Rejected` is terminal; pickups cannot leave `Completed`/`Cancelled`.
4. Stored evidence photos are re-encoded JPEGs without metadata (previously stored untouched). Old files remain servable.
5. `Collector.completedCount` counts verified-final collections (P2) and the collector's "Completed" tab keeps listing collector-completed tasks (`taskStatus:'Completed'`).
6. Collector completion ends in `Pending Verification` (24 h) before `Completed`.
7. List endpoints are capped/paginated (P1 caps, P3 cursors). Old clients see at most the first page.
8. `capture.verified` additionally requires a valid capture token (mode `enforce`), no blocking flags (P1/P3).
9. New statuses (`Pending Verification`, `Reopened`) render with a neutral badge in older clients.
10. The `/api/auth` blanket 100/15 min limiter is replaced by the tiers in §3.0.

