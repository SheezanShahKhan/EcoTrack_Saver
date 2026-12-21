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
- The original photo is stored untouched. Metadata is displayed beside it, not burned into the image.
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
