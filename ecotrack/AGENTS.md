# AGENTS.md: EcoTrack

Rules for any AI agent (Antigravity, Claude Code, others) working in this repo. Read this file, then `docs/spec/ARCHITECTURE.md` (the contract) and `docs/spec/IMPLEMENTATION_PLAN.md` (the order of work). If they disagree with the code, the **code on `main` wins for existing behaviour** and the spec wins for new behaviour. If a spec statement cannot be verified against the code, stop and report it instead of guessing.

## What this is
EcoTrack is a MERN waste-reporting app started by a teammate. Roles: `citizen`, `collector`, `admin`. Citizens report waste with photo + GPS, admins review and assign, collectors complete tasks, smart bins push fill levels.
Your branch must merge back into `main` with minimal conflicts. That is the top engineering constraint.

## Layout
```
README.md
ecotrack/server/   Express 4 + Mongoose 8, ESM ("type":"module"), Node 18+ to run, Node 20+ to test
  app.js server.js seed.js
  config/ controllers/ middleware/ models/ routes/ services/ utils/ scripts/ tests/
ecotrack/client/   React 18 + Vite 5 + Tailwind 3 (+ react-leaflet, recharts, socket.io-client)
  src/{components,context,hooks,layouts,pages/{admin,citizen,collector,public,shared},services,utils}
docs/spec/         ARCHITECTURE.md, IMPLEMENTATION_PLAN.md   (this spec pack)
.agents/workflows/ qa-audit.md                               (per-phase gate)
```
All new code goes in **new files** (models, services, middleware, routers, pages, hooks). Existing files get small, surgical edits.

## Commands
Run from `ecotrack/server` unless noted.
| Task | Command |
|---|---|
| Install | `npm install` (server) and `npm install` in `ecotrack/client` |
| Seed demo data | `npm run seed` (needs `MONGO_URI`) |
| Dev server | `npm run dev` (client: `npm run dev` in `ecotrack/client`) |
| Tests | `npm test` (runs `scripts/test-runner.js`, starts one in-memory MongoDB, Node 20+) |
| Migrations | `npm run migrate:p1` … `migrate:p4` (always `-- --dry-run` first) |
| QA helpers | `npm run qa:invariants`, `npm run qa:geo` |
| Syntax check | `node --check <file>` |
| Client build | `npm run build` in `ecotrack/client` |
There is no linter and no CI on `main` until P4. Do not add ESLint/Prettier: it would reformat teammates' files.

## Hard constraints
### 1. Pure MERN
MongoDB, Express, React + Vite + Tailwind, Node, Socket.IO, Leaflet. **Do not add** Redis, RabbitMQ, BullMQ, Kafka, PostgreSQL or any other database, any Python/Go/Java service, or a hosted queue. Use native MongoDB features instead (`2dsphere`, TTL indexes, `$geoNear`, `$geoWithin`, partial/unique indexes, `findOneAndUpdate`).

Allowed new packages, and only in the phase that lists them:
| Phase | Server | Client |
|---|---|---|
| P1 | `sharp`, `cookie-parser`; dev: `supertest`, `mongodb-memory-server` | none |
| P2 | `node-cron` | none |
| P3 | none | dev: `vite-plugin-pwa` |
| P4 | none | none |
Already installed and fine to use: `express-rate-limit`, `express-validator`, `multer`, `bcrypt`, `jsonwebtoken`, `helmet`, `socket.io`, `cloudinary`. Browser APIs (`<canvas>`, IndexedDB, `navigator.locks`, service workers) need no package. Anything else: stop and ask.

### 2. Do not break (contracts)
- **Seed logins:** `admin@ecotrack.local / Admin@12345`, `collector@ecotrack.local / Collector@123`, `citizen@ecotrack.local / Citizen@123`. Seed bins `BIN-001`..`BIN-004` keep their IDs and coordinates. `npm run seed` must keep working on an empty database.
- **Existing routes:** method, path, role guard and success response shape stay. Changes may only make a route stricter, and only where ARCHITECTURE §9.2 lists it. New response keys are additive.
- **Error shape:** `{ "message": "..." }`; new `code`/extra keys are additive (§1.1).
- **Socket events:** `notification` (to `user:<id>`), `bin:update` (to `role:admin` and `user:<collector>`), `report:update {id}` (to `role:admin`). Rooms `user:<id>` and `role:<role>`. Keep payload shapes.
- **Models and collections:** `User`, `Collector`, `WasteReport`, `PickupRequest`, `SmartBin`, `Notification`. Never rename a model, field or collection, never change a field type, never remove an enum value. Add fields and indexes only.
- **Status vocabulary:** existing `STATUSES` and `taskStatus` values stay; new values (`Pending Verification`, `Reopened`) are additive.
- **Client token key `eco_token`:** removed only by P1-T10, with the one-time cleanup described in §6.1.
- **Upload field names:** `photo` (reports, completion) and `image` (`/ai/classify`), and capture field names (`captureSource`, `capturedAt`, `lat`, `lng`, `accuracy`, `address`, `area`, `locationPermission`).

### 3. Security and honesty rules
- Never silently mock, stub, skip or weaken a security check, an AI call, or a geocode call to get a test or a demo to pass. Security checks **fail closed**.
- A demo AI result is allowed only when the caller sent `demo=true`, and it must be labelled `mode:'demo'`.
- A failed geocode returns `null`; never invent an address.
- Never commit `.env`, keys, tokens or real credentials. Never print secrets in logs or test output. Device keys and refresh/capture tokens are stored hashed (sha256) and shown once.
- Do not claim a capture token proves the photo came from a camera. It proves server-issued freshness, single use and binding to user/purpose/target (ARCHITECTURE §4.2).
- Every `req.body`/`req.query` value used in a Mongo filter or regex goes through `utils/sanitize.js`.
- New routes require an entry in `tests/helpers/routeMatrix.js`; the RBAC test fails otherwise.
- Do not use `Model.syncIndexes()` (drops indexes it does not know); do not add `$where`, `eval`, or string-built queries.

## Conventions to copy (extracted from the existing code)
**Server**
- ESM only (`import`/`export`, file extensions in imports: `'./x.js'`). No CommonJS.
- 2-space indent, single quotes, semicolons, dense one-line style is normal here. Match the surrounding file; do not reformat.
- Controllers: `export const name = asyncHandler(async (req, res) => { … })`. Errors: `throw httpError(status, 'message')`. Success: `res.json({ … })` or `res.status(201).json({ … })`.
- Routes: all in `routes/index.js` in this order: public → `r.use(protect)` → role-guarded routes → `r.use('/admin', authorize('admin'))`. New routers (`routes/publicOps.js`, `routes/ops.js`) are mounted from `routes/index.js` with a one- or two-line diff (§1.3).
- Models: default exports, `timestamps: true`.
- Validation: `express-validator` rules in the route file plus the `validate` middleware.
- Notifications: use `utils/notify.js`; sockets through `services/socket.js`.
**Client**
- Function components, default export, `.jsx`. Data via `useFetch(url, params)`, HTTP via `api` from `services/api.js`, errors via `errMsg`, toasts via `react-hot-toast`, icons from `lucide-react`.
- Tailwind utility classes plus the existing component classes `card`, `btn-primary`, `btn-ghost`, `btn-sm`, `input`, `label`, `page`. No CSS-in-JS, no new UI library.
- Pages live in `pages/<role>/`, shared UI in `components/`, layout in `layouts/DashboardLayout.jsx`.

## Merge-safety rules
1. `git fetch origin && git merge origin/main` at the start of every phase and every session. Resolve conflicts keeping the teammate's code, then re-apply your change on top.
2. Files you did not create are *surgical*: change only the lines required. No whitespace-only edits, no import reordering, no renamed identifiers, no moved functions, no formatting passes, no lockfile churn beyond the dependencies listed above.
3. Keep each task in its own commit (`P<n>-T<m>: …`). Do not mix tasks.
4. Never force-push a branch others use. Never rewrite `main`. Never commit directly to `main`.
5. If you must touch a teammate's file outside the task's *Files* list, stop and explain why in your report.

## Execution discipline
- **One phase at a time, one task at a time.** Read the task, make the change, run its Done Criteria, commit. Do not pre-build later phases.
- **Verify, do not assume.** Before using a field, route or event name, grep for it. If the spec and the code differ, report the difference.
- **You write application code only for the task at hand**; do not "improve" neighbouring code. Report it in the PR description instead.
- **Tests are real:** use `supertest` against `app.js` and the in-memory MongoDB. Put adversarial cases next to the feature they attack.
- **After each phase:** `git status` clean, `npm test` green, client `npm run build` green, tag `phase-N-complete`, then run `.agents/workflows/qa-audit.md` in a **fresh** session (a reviewer that did not write the code). Fix findings in new commits; re-run the gate.
- **Report honestly.** If something could not be run (no network, no MongoDB binary), say so and list exactly what was not verified.

## Environment
Copy `ecotrack/server/.env.example` → `.env` and `ecotrack/client/.env.example` → `.env`. Every variable is documented there. `NODE_ENV=production` refuses to boot without a strong `JWT_SECRET`, `MONGO_URI` and `CLIENT_URL`.
Local uploads go to `ecotrack/server/uploads/` (git-ignored) unless Cloudinary is configured.
