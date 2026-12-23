# EcoTrack: Smart Waste Management & Collection Platform

MERN application connecting **citizens**, **waste collectors** and **administrators**.

## Folder structure
```
ecotrack/
├── server/                      Node + Express + MongoDB API
│   ├── config/                  db connection
│   ├── controllers/             auth, reports, collector, admin, bins, misc
│   ├── middleware/              auth (JWT + roles), validation, upload, errors
│   ├── models/                  User, Collector, WasteReport, PickupRequest, SmartBin, Notification
│   ├── routes/index.js          all REST routes
│   ├── services/                socket, storage (Cloudinary/local), aiClassifier, geocode, binService, binSimulator
│   ├── utils/                   helpers, notify, capture (evidence metadata validation)
│   └── seed.js                  demo users + simulated bins
└── client/                      React + Vite + Tailwind
    └── src/ components/ pages/{public,citizen,collector,admin,shared}/ layouts/ hooks/ services/ context/ utils/
```

## Setup
Requirements: Node 18+, MongoDB running locally or an Atlas URI.

```bash
# API
cd server && cp .env.example .env     # set MONGO_URI and JWT_SECRET
npm install && npm run seed && npm run dev

# Web app (new terminal)
cd client && cp .env.example .env
npm install && npm run dev            # http://localhost:5173
```
Seed logins: `admin@ecotrack.local / Admin@12345`, `collector@ecotrack.local / Collector@123`, `citizen@ecotrack.local / Citizen@123`.

**Camera and GPS need a secure context**: use `localhost` or HTTPS. On a phone, expose the app over HTTPS (e.g. a tunnel) or the camera will not open.

## Integrations: what is real and what is demo
| Feature | Default | Real mode |
|---|---|---|
| Image storage | Saved to `server/uploads` (reported as `local`) | Set `CLOUDINARY_*` |
| AI classification | **Demo mode**: random sample, labelled "not a real AI prediction", stored with `mode: demo` | `AI_PROVIDER=http`, `AI_API_URL`, `AI_API_KEY`. The endpoint must accept raw image bytes and return `[{label, score}]` (Hugging Face image-classification style). Labels are mapped to waste categories by keyword, so accuracy depends on the model. If the AI call fails, the user is offered the labelled demo result; it is never substituted silently. |
| Smart bins | Seeded bins are flagged **Simulated**; a simulator raises fill levels every 30 s | Hardware POSTs `{binId, fillPercentage}` to `/api/bins/ingest` with header `x-device-key: $DEVICE_API_KEY`; the bin then switches to live data |
| Reverse geocoding | OpenStreetMap Nominatim (public service, rate-limited; set `GEOCODER_USER_AGENT`) | If it fails, the address stays empty. Coordinates are still saved. |
| Maps | Leaflet + OpenStreetMap tiles | n/a |
| Realtime | Socket.IO, JWT-authenticated rooms per user and role | n/a |

## Evidence rules implemented
- Live camera capture (`getUserMedia`) with GPS (`getCurrentPosition`, high accuracy, no cached position) and device capture time.
- Gallery uploads are accepted but stored as `gallery-upload`, with no capture time and flagged **unverified**.
- Denied or unavailable location is recorded (`locationPermission`) and shown; coordinates are never invented.
- `capture.capturedAt` (device time) and `createdAt` (server time) are stored separately. The server rejects future capture times.
- Uploaded photos are validated, stripped of EXIF/metadata, and re-encoded as JPEG before storage. Metadata is displayed beside the photo, not burned into the image.
- Collectors upload completion proof through the same capture flow.

**Honest limitation:** a determined user can forge `captureSource`, time and GPS values in a direct API call, because browsers cannot cryptographically attest a camera frame. "Verified" means "captured through the in-app camera flow with GPS", and admins review the evidence.

## Roles and access
Public sign-up creates citizens only. Admins create collectors. Routes are guarded by JWT + `authorize(role)`. Citizens see only their own complaints, collectors only tasks assigned to them, admins everything.

## Workflow
Pending → (Under Review) → Approved → Assigned → In Progress → Completed, or Rejected. Collector task states: Assigned → Accepted → In Progress → Completed.

## Not included / next steps
Automated tests, collector-side view of assigned pickup requests (admins manage pickups), pagination beyond 300 rows, image compression, refresh tokens.


## Configuration
Copy `ecotrack/server/.env.example` to `ecotrack/server/.env` and `ecotrack/client/.env.example` to `ecotrack/client/.env`.
Generate a strong `JWT_SECRET` (at least 32 characters) for `ecotrack/server/.env`:
```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

## Authentication & Sessions (P1)
- Access tokens are short-lived JWTs (`JWT_EXPIRES_IN=15m`) kept in memory on the client (no `localStorage`).
- Refresh tokens are stored in an `HttpOnly`, `SameSite=Lax` cookie (`eco_rt`, path `/api/auth`) and hashed with SHA-256 at rest in MongoDB (`RefreshToken`), with family rotation and reuse detection.
- `POST /api/auth/refresh` rotates the cookie and issues a new access token; `POST /api/auth/logout` revokes the token family; `POST /api/auth/logout-all` revokes all sessions and increments `User.tokenVersion`.
- Deployment note: `eco_rt` works out of the box for `localhost:5173 -> localhost:5000` (same site). In production, serve client and API under the same registrable domain (or proxy `/api` through the client origin).

## Smart Bin Device Keys (P1)
- Hardware devices authenticate `POST /api/bins/ingest` using per-bin keys (`x-device-key: ecb_...`) generated via `POST /api/bins/:id/rotate-key` and revoked via `POST /api/bins/:id/revoke-key`.
- Keys are stored as SHA-256 hashes and shown once on rotation. The legacy shared `DEVICE_API_KEY` is disabled by default unless `LEGACY_DEVICE_KEY_ENABLED=true`.

## Phase 1 Release Notes
1. **One forced re-login:** Legacy `eco_token` in `localStorage` is cleared on load; access tokens are 15-minute in-memory JWTs backed by HttpOnly `eco_rt` refresh cookies.
2. **Per-bin device keys:** Hardware must be re-keyed via `POST /api/bins/:id/rotate-key`; legacy `DEVICE_API_KEY` is ignored unless `LEGACY_DEVICE_KEY_ENABLED=true`.
3. **Stricter state transitions:** Report review decisions are allowed only from `Pending` / `Under Review`, `Rejected` is terminal, and pickups cannot leave `Completed` / `Cancelled`.
4. **Re-encoded evidence photos:** Uploaded images are validated with `sharp`, stripped of EXIF/metadata, and stored as JPEG.
5. **List endpoint caps:** List endpoints are capped at 200 items.
6. **Tiered rate limiting:** The blanket `/api/auth` limiter is replaced by per-endpoint rate-limit tiers (`RATE_LIMITED`, HTTP 429).

## Capture Tokens & Field Resilience (P3)
- `POST /api/capture/token` issues a single-use, time-boxed SHA-256-hashed nonce bound to `user`, `purpose` (`report`|`completion`), and `targetId`.
- **Honest scope:** A capture token proves server-issued freshness, single use, and binding to the user/purpose/target — it does **not** cryptographically prove the image came from a physical camera.

## Architecture & Runbook (P4)
- **Architecture:** Pure MERN (`ecotrack/server` Express 4 + Mongoose 8 + Socket.IO, `ecotrack/client` React 18 + Vite 5 + Tailwind 3 + Leaflet + PWA). Geospatial clustering (`Incident`), SLA escalation (`node-cron`), `sharp` image re-encoding, single-use `CaptureToken`s, `GeocodeCache` Nominatim worker (`<= 1 req/s`), async AI job queue, and k-anonymous `/api/public/sla` dashboard.
- **Migrations:** Always run with `-- --dry-run` first (`npm run migrate:p1 -- --dry-run` through `migrate:p4`) after a `mongodump`.
- **Single-instance workers:** Enable `ENABLE_SCHEDULER=true` and `GEOCODE_WORKER=true` on a single API instance.

## Release Notes (Full §9.2)
1. One forced re-login (legacy `eco_token` is dropped; access tokens are 15 min; refresh cookie is HttpOnly).
2. Hardware must be re-keyed with `POST /api/bins/:id/rotate-key`; legacy shared `DEVICE_API_KEY` is ignored unless `LEGACY_DEVICE_KEY_ENABLED=true`.
3. Report review decisions only from `Pending`/`Under Review`; `Rejected` is terminal; pickups cannot leave `Completed`/`Cancelled`.
4. Stored evidence photos are re-encoded JPEGs without metadata (EXIF/GPS stripped).
5. `Collector.completedCount` increments at verification finalization (after citizen confirm or 24h auto-close).
6. Collector completion ends in `Pending Verification` (24h window) before `Completed`.
7. List endpoints are cursor-paginated (default 50, max 200).
8. `capture.verified` requires a valid single-use `CaptureToken` (in `enforce` mode) and no blocking flags.
9. New statuses (`Pending Verification`, `Reopened`) have dedicated badges.
10. Blanket `/api/auth` limiter replaced by per-endpoint rate-limit tiers (`RATE_LIMITED`, HTTP 429).
