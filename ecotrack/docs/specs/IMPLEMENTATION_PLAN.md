# EcoTrack Hardening: Implementation Plan (`docs/spec/IMPLEMENTATION_PLAN.md`)

> Baseline: `main` @ `48c9cf4` (GitHub `SheezanShahKhan/EcoTrack_Saver`). Repo root contains `README.md` and `ecotrack/` only. Paths below are relative to the repo root.
> Companion files: `docs/spec/ARCHITECTURE.md` (the contract; section numbers like **§4.3** refer to it), `AGENTS.md` (behaviour rules), `.agents/workflows/qa-audit.md` (the per-phase gate).
> **The original `ecotrack_implementation_plan.md` was not available when this plan was written.** The four phases below follow the phase brief supplied with the task. If the original plan file exists, diff its task list against this one before starting P1 and reconcile in a PR comment, not silently.

## How to execute this plan

1. **One phase per branch.** Branch from `main`, never from another phase unless stated:
   `feat/p1-data-security-core` → `feat/p2-workflow-ops` → `feat/p3-field-resilience` → `feat/p4-accountability-qa`.
   Each later branch is created **after** the previous phase's QA gate passed and its branch was merged (or, if the team wants one PR, branched from the previous phase branch and rebased).
2. **Start of every phase and every working day:** `git fetch origin && git merge origin/main` into the phase branch. Resolve conflicts by keeping the teammate's code and re-applying the surgical change on top. Never `git checkout --theirs` a whole file.
3. **One commit per task**, message `P<n>-T<m>: <imperative summary>`. Do not squash across tasks (the QA workflow reads the per-task diff).
4. **Do not start the next task until the current task's Done Criteria pass.** Do not start the next phase until `.agents/workflows/qa-audit.md` passes for the current one, in a **fresh** Antigravity session.
5. **Surgical edits only** on files marked *(surgical)*: no reformatting, no import reordering, no renamed variables, no moved functions. Keep 2-space indent, single quotes, semicolons and the existing dense one-line style.
6. **No new dependency** beyond those listed in the task. Allowed list per phase is in `AGENTS.md`.
7. **Never mock or stub a security check or an AI/geocode call to make a test pass.** Use real code paths with test data (`mongodb-memory-server`, local fixtures). If a dependency is unreachable the feature must fail closed (see ARCHITECTURE §0.2 item 4).
8. Run all commands from `ecotrack/server` or `ecotrack/client` as stated. Test commands need Node 20+ (Node 18 is enough to run the app).

**Environment variables** are introduced exactly as listed in ARCHITECTURE §8; the `.env.example` files are created in P1-T1 with every block present, and later phases only *start reading* variables already documented there.

---

# PHASE 1: Data and Security Core

Goal: close the audited holes without changing any public route shape; add the test harness first so every later phase is verified.
Branch: `feat/p1-data-security-core`.

### P1-T1: Repo hygiene and `.env.example` files
- **Files:** `.gitignore` (new, repo root), `ecotrack/server/.env.example` (new, **exact content of ARCHITECTURE §8.1**), `ecotrack/client/.env.example` (new, §8.2), `README.md` (append only).
- **Instructions:**
  1. `.gitignore`: `node_modules/`, `.env`, `.env.*` with `!.env.example`, `dist/`, `uploads/`, `coverage/`, `*.log`, `.DS_Store`, `.vscode/`, `.idea/`, `.agents/scratch/`.
  2. Run `git ls-files | grep -E '(^|/)\.env($|\.)' | grep -v example`. If anything is tracked, stop and report it; do not rewrite history yourself.
  3. Copy the two env files verbatim from §8. Every variable found in code (AI_API_KEY, AI_API_URL, AI_PROVIDER, CLIENT_URL, CLOUDINARY_*, DEVICE_API_KEY, GEOCODER_USER_AGENT, JWT_EXPIRES_IN, JWT_SECRET, MONGO_URI, NODE_ENV, PORT, SERVER_URL, SIMULATE_BINS, SIM_INTERVAL_MS, VITE_API_URL) must be present; new variables are present but commented where the phase has not landed.
  4. README: append a "Configuration" section (copy `.env.example` → `.env`, how to generate `JWT_SECRET` with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`). Do not delete existing README text.
- **Done Criteria:** `git check-ignore ecotrack/server/.env` exits 0; `git ls-files | grep -E '\.env$'` is empty; both example files exist and contain no real secret values; every `process.env.X` / `import.meta.env.X` found by `grep -rhoE "process\.env\.[A-Z_]+" ecotrack/server --include=*.js --exclude-dir=node_modules | sort -u` appears in the server example.
- **Commit:** `P1-T1: add .gitignore and .env.example files`.

### P1-T2: Test harness (pulled forward so every task is verifiable)
- **Files:** `ecotrack/server/package.json` *(surgical: scripts + devDependencies)*, `ecotrack/server/scripts/test-runner.js` (new), `ecotrack/server/tests/helpers/app.js`, `tests/helpers/db.js`, `tests/helpers/auth.js`, `tests/helpers/routeMatrix.js` (new), `tests/smoke.test.js` (new).
- **Dev dependencies:** `supertest`, `mongodb-memory-server` (pin to a version that downloads MongoDB 6.x or newer).
- **Instructions:**
  1. `scripts/test-runner.js`: starts **one** `MongoMemoryServer`, sets `process.env.MONGO_URI`, `NODE_ENV=test`, a fixed 48-char `JWT_SECRET`, then `spawn`s `node --test --test-concurrency=1 tests/` and forwards the exit code; always stops the server (also on SIGINT).
  2. `package.json` scripts: `"test": "node scripts/test-runner.js"`. Do not touch `start`/`dev`/`seed`.
  3. `helpers/app.js` imports `createApp` (or the default export) from `app.js` without opening a port; `helpers/db.js` connects/clears collections between tests; `helpers/auth.js` creates users via the real `User` model and logs in through the real `/api/auth/login` route.
  4. `helpers/routeMatrix.js` exports the route policy table of §3.12 for routes that exist **today** (the P-tagged rows are added by their own phase).
  5. `smoke.test.js`: `GET /api/health` is 200; unauthenticated `GET /api/reports/mine` is 401.
- **Done Criteria:** `cd ecotrack/server && npm test` exits 0 and runs ≥ 2 tests; running it twice leaves no stray `mongod` process (`pgrep mongod` empty).
- **Commit:** `P1-T2: add node:test + supertest + mongodb-memory-server harness`.

### P1-T3: Env module and fail-fast startup
- **Files:** `ecotrack/server/config/env.js` (new, §1.2), `ecotrack/server/server.js` *(surgical: call `assertEnv()` before `connectDB()`)*.
- **Instructions:** implement the Proxy-based lazy `env` and `assertEnv()` exactly as §1.2. Production boot refuses a missing/short `JWT_SECRET`, missing `MONGO_URI`, `CLIENT_URL` unset. Development only warns. Do **not** convert existing `process.env` reads elsewhere (that is a needless diff); new code uses `env`.
- **Done Criteria:** with `NODE_ENV=production` and no `JWT_SECRET`, `node server.js` exits non-zero with a message naming the variable; with `NODE_ENV=development` the same prints a warning and boots; unit test `tests/env.test.js` covers both.
- **Commit:** `P1-T3: add env module and startup assertions`.

### P1-T4: Surgical bug fixes (audit items, no new features)
- **Files (all surgical):** `ecotrack/server/middleware/error.js` (`httpError` extension §1.1), `ecotrack/server/utils/sanitize.js` (new §1.4), `ecotrack/server/controllers/*.js` and `ecotrack/server/app.js` as listed. Cite the audit item numbers from the chat audit in the commit body.
- **Instructions:**
  1. `httpError(status, message, errorCode, extra)` backward compatible; `errorHandler` emits `code` and `extra` keys only when provided.
  2. `app.set('trust proxy', env.TRUST_PROXY)` per §8 (default `0`) in `app.js`.
  3. Bin ingest: a reading of `0` must be stored as `0` (the current falsy check turns it into null/ignored). Validate `fillPercentage` 0–100 numeric.
  4. NoSQL operator injection: apply `utils/sanitize.js` string coercion to `req.body.email`, `req.query.status|category|area|search`, and any value interpolated into a Mongo filter or `new RegExp`. Escape regex input.
  5. Report review: reject a decision on a report that is not `Pending`/`Under Review` (message format unchanged, status 400) and make `Rejected` terminal.
  6. PII: `GET /reports/:id` and list responses stop returning the citizen's `email`/`phone`/`passwordHash` to roles that do not need them; strip with an explicit `select`. Collectors only see the citizen's display name.
  7. List endpoints get hard caps (`limit` default 100, max 200) without changing the response shape (array stays an array).
  8. `Profile` password change requires `currentPassword` (server side only here; client side in P1-T9).
- **Done Criteria:** a test per item in `tests/p1-bugfixes.test.js`, each failing on `main` and passing on the branch (verify by running the new test file against `git stash`ed fixes once). `npm test` green.
- **Commit:** one commit per numbered item, `P1-T4a` … `P1-T4h`.

### P1-T5: Model additions
- **Files:** `models/User.js`, `models/SmartBin.js`, `models/WasteReport.js`, `models/PickupRequest.js` (P2 field list is **not** added here), `models/Notification.js` *(all surgical, §2.1, §2.3, §2.4 P1 columns, §2.6)*, `models/RefreshToken.js` (new, §2.2).
- **Instructions:** add only the P1 fields and indexes listed in §2.11. Do **not** call `syncIndexes()` anywhere (it drops unmanaged indexes); indexes are created by `migrate-p1` and by Mongoose `autoIndex` in dev only.
- **Done Criteria:** `node --check` on every file; test asserts `SmartBin.schema.path('geo')` exists and that `await Model.collection.indexes()` after `createIndexes()` contains every P1 row of §2.11; existing seed still runs (`npm run seed` against a scratch DB).
- **Commit:** `P1-T5: P1 model fields and indexes`.

### P1-T6: Access + rotating refresh tokens
- **Files:** `services/tokenService.js` (new, §4.1), `controllers/authController.js` *(surgical)*, `routes/index.js` *(surgical, add `/auth/refresh`, `/auth/logout`, `/auth/logout-all`)*, `middleware/auth.js` *(surgical: verify `tokenVersion`)*, `services/socket.js` *(surgical: same check on handshake)*, `app.js` *(add `cookie-parser`, strict `Origin` check for cookie routes)*.
- **Dependencies:** `cookie-parser`.
- **Instructions:** follow §3.1 and §4.1 exactly: access JWT 15 min; refresh cookie `eco_rt` HttpOnly, `SameSite=Lax`, `Secure` in production, `Path=/api/auth`; sha256 hash at rest; rotation with family reuse detection and the 10 s race grace; `logout-all` bumps `User.tokenVersion`. `login` and `register` keep returning `{ token, user }` (additive `expiresIn`).
- **Done Criteria:** `tests/p1-auth.test.js`: login sets cookie; refresh rotates; replaying the old refresh within grace gives `REFRESH_RACE`, after grace gives `REFRESH_REUSED` and revokes the family (the newest token then fails too); a deactivated user cannot refresh; token with old `tokenVersion` gets 401; seed credentials still log in; no `eco_rt` value appears in the DB in plaintext.
- **Commit:** `P1-T6: rotating refresh tokens and token versioning`.

### P1-T7: Per-bin device keys and oscillation detection
- **Files:** `services/deviceKeyService.js`, `services/faultService.js` (new, §4.5), `controllers/binController.js` and `routes/index.js` *(surgical)*, (the `DEVICE_API_KEY` check lives today in `ingest` inside `controllers/binController.js`, line ≈ 36; keep it there and delegate to `deviceKeyService`).
- **Instructions:** `ecb_` + 32 random bytes, hashed with sha256, shown once by `POST /bins/:id/rotate-key`; `POST /bins/:id/revoke-key`; ingest accepts per-bin key bound to the `binId` in the body; legacy global key only when `LEGACY_DEVICE_KEY_ENABLED=true`. Oscillation per §4.5 sets `fault` and stops alert fan-out for that bin; a sane reading clears it after the cool-down.
- **Done Criteria:** `tests/p1-bins.test.js`: bin A's key cannot ingest for bin B; revoked key → 401 `DEVICE_KEY_INVALID` with the same message as an unknown key; legacy key rejected by default; ingest `0` stored; the sequence 20→80→20→80 within 30 min flags a fault and sends **no** second collector notification; response times for valid/invalid keys use constant-time comparison (`crypto.timingSafeEqual` present in the diff).
- **Commit:** `P1-T7: per-bin device keys and sensor fault detection`.

### P1-T8: `imageGuard`, safe uploads, duplicate and travel flags
- **Files:** `middleware/imageGuard.js` (new, §4.3), `middleware/upload.js` *(surgical)*, `services/imageService.js` (new, wraps `sharp`), `services/storage.js` and `utils/capture.js` *(surgical: only if they need the new `req.file` fields)*, `services/captureService.js` (new; P1 part = flags only, §4.4), `controllers/reportController.js` and `controllers/collectorController.js` *(surgical: call the guard result)*, `app.js` *(surgical: harden `/uploads` static serving)*.
- **Dependencies:** `sharp`.
- **Instructions:** sniff magic bytes, decode with `sharp` (`limitInputPixels`, `failOn: 'error'`, no animation), re-encode to JPEG, strip EXIF, compute SHA-256 of the **original** bytes; respond `415 INVALID_IMAGE` on failure. Serve `/uploads` with filename allow-list `^[a-f0-9-]{36}\.jpg$`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox`, `Content-Disposition: inline`. Flags per §4.4 (`duplicate-image`, `duplicate-image-other-user`, `impossible-travel`, `low-accuracy`, `stale-capture`, `gallery-source`). `capture.verified` rules from §9.2 item 8.
- **Done Criteria:** `tests/p1-uploads.test.js` using fixtures generated in-test (no binary files committed except tiny ones under `tests/fixtures/`): a PNG renamed `.jpg` is re-encoded; an HTML file with `Content-Type: image/jpeg` → 415; a JPEG with an appended `<script>` polyglot payload has the payload removed from the stored bytes; a 100 000 × 100 000 px image is refused without memory blow-up; EXIF GPS is absent from the stored file; the same photo twice by one user sets `duplicate-image`; by two users sets `duplicate-image-other-user` on the second; `GET /uploads/../.env` and `GET /uploads/x.html` → 404.
- **Commit:** `P1-T8: image guard, safe uploads, capture flags`.

### P1-T9: Rate-limit tiers
- **Files:** `middleware/rateLimits.js` (new, §3.0), `routes/index.js` and `app.js` *(surgical: replace the `/api/auth` blanket limiter, attach tiers)*.
- **Done Criteria:** `tests/p1-ratelimit.test.js` with `RATE_LIMIT_TEST=true`: 11th login for one email in the window → 429 `RATE_LIMITED` with `RateLimit-*` headers, while another email still works; ingest limiter keys on `binId`; the limiter does not trust `X-Forwarded-For` unless `TRUST_PROXY` is set.
- **Commit:** `P1-T9: rate-limit tiers`.

### P1-T10: Client auth seam
- **Files (all surgical):** `ecotrack/client/src/services/api.js`, `context/AuthContext.jsx`, `context/NotificationContext.jsx`, `pages/shared/Profile.jsx` (§6.1), `ecotrack/client/vite.config.js` (dev proxy only if not already present).
- **Instructions:** in-memory access token; single-flight refresh; legacy `eco_token` removed once; network errors never log the user out; `Profile` sends `currentPassword`.
- **Done Criteria:** `cd ecotrack/client && npm run build` succeeds; manual script in the QA workflow (log in, reload, still logged in; delete the cookie, next call redirects to login; kill the API, UI shows errors but stays logged in); `grep -rn "eco_token" ecotrack/client/src` only matches the one-time cleanup line.
- **Commit:** `P1-T10: client refresh-token flow`.

### P1-T11: `migrate-p1`
- **Files:** `ecotrack/server/scripts/migrate-p1.js` (new, §9.1), `package.json` *(surgical: `"migrate:p1"`)*.
- **Instructions:** idempotent, `--dry-run`, summary output; backfill `SmartBin.geo`, create P1 indexes with `createIndexes()`, set `tokenVersion: 0` where missing. No destructive operations.
- **Done Criteria:** running twice reports `0 changed` the second time; `--dry-run` changes nothing (test compares collection hashes).
- **Commit:** `P1-T11: migrate-p1 script`.

### P1-T12: P1 tests, RBAC matrix, docs
- **Files:** `tests/rbac-matrix.test.js` (new), `tests/helpers/routeMatrix.js` *(extend)*, `README.md` *(append: auth flow, device keys, release notes from §9.2 items 1–4, 7, 10)*.
- **Instructions:** the RBAC test iterates every row of the matrix with each of `anonymous`, `citizen`, `collector`, `admin` and asserts allowed roles get a non-401/403 (a 400/404/422 is fine) and every other role gets 401 or 403. It also asserts that every route registered on the Express router appears in the matrix (so a new route without a policy fails CI).
- **Done Criteria:** `npm test` green; the matrix test fails if a route is added to `routes/index.js` without a matrix row (prove it once by adding a dummy route locally and reverting).
- **Commit:** `P1-T12: RBAC deny-matrix test and docs`.

### Phase 1 checkpoint
```
cd ecotrack/server && npm test && node --check server.js
cd ../client && npm run build
git status --porcelain          # must be empty
git tag phase-1-complete && git push -u origin feat/p1-data-security-core --tags
```
Then run `.agents/workflows/qa-audit.md` with `PHASE=1` in a **fresh** session. Open the PR into `main` only after it passes. PR description must list §9.2 items 1–4, 7, 10 as deliberate behaviour changes.

---

# PHASE 2: Workflow and Operations

Goal: incident queue, collector pickup view, geofenced completion, citizen reopen loop, SLA cron. Branch: `feat/p2-workflow-ops` (from `main` after P1 merged).
New dependency: `node-cron`.

### P2-T1: Models and indexes
- **Files:** `models/Incident.js` (new, §2.8), `models/WasteReport.js` *(surgical: P2 fields `incident`, `verification`, `reopenCount`)*, `models/PickupRequest.js` *(surgical, §2.5)*, `models/Collector.js` untouched.
- **Done Criteria:** all P2 rows of §2.11 exist after `createIndexes()`; `tests/p2-models.test.js` asserts them.
- **Commit:** `P2-T1: Incident model and P2 fields`.

### P2-T2: Workflow state machine
- **Files:** `services/workflow.js` (new, §5.1).
- **Instructions:** every transition is a single `findOneAndUpdate` with the allowed-from set in the filter; return `null` → `INVALID_TRANSITION`. Fan-out to member reports in one `updateMany`. No read-then-write.
- **Done Criteria:** `tests/p2-workflow.test.js`: 20 concurrent `assign` calls on one incident produce exactly one success; every illegal transition (table in §5.1) is refused; a member report never has a status different from its incident after fan-out (run `scripts/qa/check-invariants.js`).
- **Commit:** `P2-T2: atomic workflow state machine`.

### P2-T3: Clustering and triage
- **Files:** `services/incidentService.js` (`attachReport`, `reconcileSweep`, §5.3), `services/triageService.js` (§5.4), `utils/geo.js` *(full version, §1.6)*.
- **Hooks (surgical):** `controllers/reportController.js` `createReport` calls `attachReport` after the report is saved; failure to cluster must **not** fail the report (log and let `reconcileSweep` repair it).
- **Done Criteria:** two reports 20 m apart in the same category join one incident; 400 m apart do not; concurrent creation of 10 nearby reports yields one incident (no duplicates); the centroid update uses optimistic concurrency (test forces a conflict); priority score ordering matches the worked example in §5.4.
- **Commit:** `P2-T3: clustering and auto-triage`.

### P2-T4: Admin incident endpoints and legacy delegation
- **Files:** `controllers/incidentController.js` (new), `routes/ops.js` (new, mounted before `export default r;` in `routes/index.js`: ~3 line diff), `controllers/adminController.js` *(surgical: legacy `review`/`assign` delegate to `workflow.js`)*.
- **Contracts:** §3.4. Legacy responses unchanged.
- **Done Criteria:** legacy `PATCH /admin/reports/:id/assign` still returns the old shape and now also updates the incident; `GET /admin/incidents` paginates with the P1 caps (cursors arrive in P3); matrix rows for the new routes added and green.
- **Commit:** `P2-T4: admin incident endpoints`.

### P2-T5: Collector queue, route and GPX
- **Files:** `services/queueService.js` (§5.5), `controllers/collectorController.js` *(surgical)*, `routes/ops.js`.
- **Instructions:** queue uses `$geoNear` as the first stage with `key: 'geo'`, `query` filtered to the collector's open incidents/bins, `spherical: true`; the collector's position is a **validated** query parameter, never taken from the body. Route legs are chunked at 3 waypoints + 1 destination per Google Maps URL (≤ 2,048 chars); GPX export is the OSM-ecosystem option.
- **Done Criteria:** `scripts/qa/explain-geo.js` shows `GEO_NEAR_2DSPHERE` / index scan (no `COLLSCAN`) for the queue query; a collector cannot see another collector's incidents; 10 stops produce 3 chunked URLs each under 2,048 chars; GPX validates as XML.
- **Commit:** `P2-T5: collector queue and route export`.

### P2-T6: Geofenced completion, verification, reopen
- **Files:** `services/completionService.js` (§5.6), `controllers/collectorController.js` and `controllers/reportController.js` *(surgical)*, `routes/ops.js` (`POST /collector/incidents/:id/complete`, `POST /reports/:id/verify` is registered in `routes/index.js` next to the other report routes, §3.6).
- **Instructions:** haversine distance between the proof GPS and the incident centroid ≤ `COMPLETION_GEOFENCE_METERS` (default 150 m, plus up to `GEOFENCE_ACCURACY_BONUS_M` of reported accuracy; fixes worse than `GEOFENCE_MAX_ACCURACY_M` (100 m) are refused); no GPS when the incident has coordinates → `GEOFENCE_NO_GPS`. Success → `Pending Verification` with `verification.dueAt = now + 24h`. Citizen `confirm` → `Completed`, `reopen` → `Reopened` (+ limiter `reopen`); the sweep finalizes after 24 h without action. `Collector.completedCount` only increments at finalization.
- **Done Criteria:** `tests/p2-completion.test.js`: collector 500 m away → 422 `GEOFENCE_FAILED` with `distanceM`; a different collector → 403; second completion → 409; a citizen who did not file a member report of the incident cannot verify (403/404); reopen by the owner puts it back in the admin queue with `reopenCount` 1; `completedCount` increments exactly once even when `finalize` runs twice.
- **Commit:** `P2-T6: geofenced completion and verification loop`.

### P2-T7: SLA scheduler
- **Files:** `services/slaService.js`, `services/scheduler.js` (§5.7), `server.js` *(surgical: `startScheduler()` after DB connect, guarded by `ENABLE_SCHEDULER=true`)*.
- **Done Criteria:** `tests/p2-sla.test.js` calls the sweep functions directly (no timers): overdue incident escalates once (idempotent on a second run), verification window expiry finalizes, `reconcileSweep` repairs a deliberately drifted member report. The cron schedule strings are asserted with `cron.validate`.
- **Commit:** `P2-T7: SLA escalation and sweeps`.

### P2-T8: Collector pickup view
- **Files:** `controllers/collectorController.js`, `routes/ops.js` (§5.9), `models/PickupRequest.js`.
- **Done Criteria:** a collector sees only pickups assigned to them; completing a pickup twice → 409; admin `PATCH /admin/pickups/:id` cannot move out of `Completed`/`Cancelled` (§9.2 item 3).
- **Commit:** `P2-T8: collector pickups`.

### P2-T9: Sockets
- **Files:** `services/socket.js` *(surgical)*, emitters in the services above (§7.2). Existing events `notification`, `bin:update`, `report:update` keep their payloads; new events are additive (`incident:update`, `queue:update`).
- **Done Criteria:** test connects a `socket.io-client` as each role; an event for collector A is never received by collector B; an unauthenticated handshake is refused.
- **Commit:** `P2-T9: incident socket events`.

### P2-T10: Client pages
- **Files:** `client/src/pages/admin/Incidents.jsx`, `pages/collector/Queue.jsx`, `pages/collector/Pickups.jsx`, `components/VerificationPanel.jsx` (new); `App.jsx` and the sidebar definition in `layouts/DashboardLayout.jsx` *(surgical: routes and nav entries only)*; `pages/citizen/Complaints.jsx` and `pages/shared/ComplaintDetail.jsx` *(surgical: render `VerificationPanel` when status is `Pending Verification`)*; badge colors for the new statuses in the existing status-badge helper.
- **Conventions:** only existing Tailwind component classes, `useFetch`, `errMsg`, `react-hot-toast`.
- **Done Criteria:** `npm run build` green; each new page handles loading, empty and error states; no new npm package.
- **Commit:** `P2-T10: P2 client pages`.

### P2-T11: `migrate-p2`, QA scripts, tests
- **Files:** `scripts/migrate-p2.js` (§9.1), `scripts/qa/explain-geo.js`, `scripts/qa/check-invariants.js`, `package.json` scripts `migrate:p2`, `qa:geo`, `qa:invariants`; extend `tests/helpers/routeMatrix.js`.
- **Done Criteria:** migrate on a database seeded with 30 legacy reports creates incidents idempotently; `npm run qa:invariants` exits 0 on a clean DB and non-zero when a drift fixture is inserted; `npm test` green.
- **Commit:** `P2-T11: migrate-p2 and QA scripts`.

### Phase 2 checkpoint
```
cd ecotrack/server && npm test && npm run qa:invariants && npm run qa:geo
cd ../client && npm run build
git tag phase-2-complete && git push -u origin feat/p2-workflow-ops --tags
```
Run `.agents/workflows/qa-audit.md` with `PHASE=2` in a fresh session before the PR.

---

# PHASE 3: Field Resilience

Branch: `feat/p3-field-resilience`. New client dev dependency: `vite-plugin-pwa`. No new server dependencies.

### P3-T1: Capture tokens
- **Files:** `models/CaptureToken.js` (§2.9), `services/captureService.js` *(extend, §4.2)*, `controllers/captureController.js` (new), `routes/ops.js` (`POST /capture/token`), `controllers/reportController.js` and `controllers/collectorController.js` *(surgical: consume the token atomically)*.
- **Instructions:** 32 random bytes, sha256 at rest, TTL; bound to `user`, `purpose` (`report`|`completion`) and `targetId`; consumed by `findOneAndUpdate({ used:false, expiresAt:{$gt:now} … })`; `CAPTURE_TOKEN_MODE=enforce|report-only`. Field tokens (24 h) exist only for offline completion. **Document in code and README that the token proves server-issued freshness, not camera origin.**
- **Done Criteria:** `tests/p3-capture.test.js`: expired token → `CAPTURE_TOKEN_INVALID`; reused token → same; token of user A used by user B → same; token for report purpose used for completion → same; two concurrent submissions with one token → exactly one succeeds; `report-only` mode accepts but records the `no-token` flag.
- **Commit:** `P3-T1: single-use capture tokens`.

### P3-T2: Canvas compression and capture hook
- **Files:** `client/src/utils/imageCompress.js` (new, §6.2), `client/src/hooks/useLiveCapture.js` and the gallery hook file *(surgical, §6.3)*.
- **Done Criteria:** a 4000×3000 test image compresses to ≤ 1600 px longest edge and typically ≤ 500 KB (browser check in the QA workflow, plus a Node-free unit test of the scaling math); compression failure returns the original file; build green.
- **Commit:** `P3-T2: canvas compression and capture hook`.

### P3-T3: Cursor pagination
- **Files:** `utils/pagination.js` (§1.5), list controllers *(surgical)*, `client/src/hooks/useCursorList.js` (§6.4), list pages that currently load everything *(surgical)*.
- **Instructions:** cursor = base64url of `{ t, id }` plus an endpoint tag; sort `(createdAt desc, _id desc)`; fetch `limit + 1` to compute `hasMore`; invalid or foreign cursor → 400 `CURSOR_INVALID`. Old clients that send no `limit` still get an array (compat shim in §3.8).
- **Done Criteria:** `tests/p3-pagination.test.js`: 125 reports with 20 sharing the same `createdAt` page through with no duplicates and no gaps at `limit=50`; `limit=0`, `-1`, `501` → 422/400 per §3.8; a cursor from `/map/reports` rejected by `/admin/reports`.
- **Commit:** `P3-T3: cursor pagination`.

### P3-T4: Viewport map queries
- **Files:** `controllers/mapController.js` (new), `routes/ops.js` (`GET /map/reports|incidents|bins`, §3.9), `utils/geo.js` *(bbox parsing)*, `client/src/components/MapView.jsx` *(surgical: `fit`, `onViewportChange`)*, `client/src/components/ViewportMap.jsx` (new), `client/src/pages/admin/Analytics.jsx` line ≈ 22 *(surgical: swap to `ViewportMap`)*.
- **Instructions:** `$geoWithin: { $geometry: Polygon }` (not `$box`, which 2dsphere does not serve); reject spans over `MAP_MAX_SPAN_DEGREES`; split a bbox that crosses the antimeridian into two queries; cap at `limit` and return `truncated`.
- **Done Criteria:** `tests/p3-map.test.js` covers every boundary listed in §6.4 (antimeridian, `e<=w`, `s>=n`, NaN, over-wide span, exactly `limit` vs `limit+1`); `npm run qa:geo` shows an index scan for all three map queries; the admin map re-queries on pan and cancels stale requests.
- **Commit:** `P3-T4: viewport map endpoints and ViewportMap`.

### P3-T5: PWA shell
- **Files:** `client/vite.config.js` *(surgical: add `VitePWA(...)`, §6.5)*, `client/public/icons/*` (generated by `scripts/make-pwa-icons.js` using the existing `sharp` in the **server** workspace, committed as PNGs), `client/index.html` *(surgical: theme-color meta)*.
- **Done Criteria:** `npm run build` outputs `sw.js` and `manifest.webmanifest`; `grep -c "/api" dist/sw.js` shows `/api` only in the **deny** list; Lighthouse-style check in the QA workflow: installable, and `/api/*` is never served from a cache (go offline → reports list shows the snapshot banner, not stale network data silently).
- **Commit:** `P3-T5: PWA shell`.

### P3-T6: IndexedDB outbox and sync
- **Files:** `client/src/utils/offlineDb.js`, `services/syncQueue.js`, `context/OfflineContext.jsx`, `components/OfflineBanner.jsx` (new); `hooks/useFetch.js` *(surgical: optional `snapshotKey`)*; `pages/collector/TaskDetails.jsx` *(surgical: enqueue rule §6.5)*; `layouts/DashboardLayout.jsx` and `main.jsx` *(surgical: provider and banner)*; `context/AuthContext.jsx` *(surgical: `wipeUser` on logout)*.
- **Server side:** `controllers/collectorController.js` *(surgical: idempotency by `clientRequestId`, `offlineQueued`, `replayed:true`)*; unique partial index `{citizen,clientRequestId}` is on `WasteReport` for report creation and `{collector,clientRequestId}` is stored on the completion record per §2.4.
- **Done Criteria:** `tests/p3-idempotency.test.js`: the same `clientRequestId` posted twice yields one completion and the second response has `replayed:true`; DevTools-offline manual script in the QA workflow: complete a task offline, reconnect, exactly one upload happens, the banner clears; logout wipes IndexedDB; a queued item for user A is not sent while user B is logged in.
- **Commit:** `P3-T6: offline outbox and sync`.

### P3-T7: `migrate-p3` and tests
- **Files:** `scripts/migrate-p3.js`, `package.json` script; update `routeMatrix.js` for `/capture/token`, `/map/*`.
- **Done Criteria:** `npm test` green; `npm run migrate:p3` idempotent.
- **Commit:** `P3-T7: migrate-p3 and matrix`.

### Phase 3 checkpoint
```
cd ecotrack/server && npm test && npm run qa:invariants && npm run qa:geo
cd ../client && npm run build
git tag phase-3-complete && git push -u origin feat/p3-field-resilience --tags
```
Run `.agents/workflows/qa-audit.md` with `PHASE=3`.

---

# PHASE 4: Public Accountability, Async Pipelines and QA

Branch: `feat/p4-accountability-qa`. No new dependencies.

### P4-T1: Public SLA dashboard
- **Files:** `controllers/publicController.js` (new: `slaStats`; the existing `publicStats` stays in `controllers/miscController.js` untouched), `routes/publicOps.js` (new, mounted **before** `r.use(protect)` in `routes/index.js`), `client/src/pages/public/Accountability.jsx` (new), `App.jsx` and `components/Sections.jsx` (`PublicNav`) *(surgical)*.
- **Instructions:** §5.8: aggregate only; any category/priority/area group with fewer than `PUBLIC_MIN_GROUP_SIZE` (default 5) incidents is **omitted** and counted in `suppressed` (k-anonymity); percentiles computed in Node after a lean aggregation (no `$percentile`); no coordinates under a configurable precision, no citizen identifiers, no photos; `publicRead` limiter; `Cache-Control: public, max-age=60`.
- **Done Criteria:** `tests/p4-public.test.js`: response contains no key matching `/email|phone|citizen|photo|user/i` (deep scan); an area with 3 incidents never appears by name; unauthenticated access works; 61st request in a minute → 429; the page renders with no data (empty state).
- **Commit:** `P4-T1: public SLA dashboard`.

### P4-T2: Geocode cache and worker
- **Files:** `models/GeocodeCache.js` (§2.10), `services/geocode.js` *(surgical: cache-first)*, `services/geocodeWorker.js` (§7.4), `server.js` *(surgical: start only when `GEOCODE_WORKER=true`)*.
- **Instructions:** one worker instance, ≤ 1 request/s globally, identifying `GEOCODER_USER_AGENT`, rounded-coordinate cache key, negative caching with back-off. A failed lookup stores `status:'failed'` and returns `null`; never fabricate an address.
- **Done Criteria:** `tests/p4-geocode.test.js` runs the worker against a **local HTTP server started in the test** that imitates the Nominatim response shape (this is a real network path, not a mock of the module); 20 queued lookups take ≥ 19 s of spacing (assert with fake clock injected through an options parameter, not by mocking `fetch`); cache hit performs zero HTTP calls; an HTTP 500 results in `failed` and a retry time, and `GET /geo/reverse` returns `{ address: null }`.
- **Commit:** `P4-T2: geocode cache and worker`.

### P4-T3: Async AI classification
- **Files:** `services/aiJobs.js` (§7.3), `controllers/reportController.js` *(surgical: add `createAiJob`/`getAiJob` next to the existing `classify`, `aiInfo`, `geoReverse` handlers; keep `POST /ai/classify` synchronous)*, `routes/index.js` *(surgical)*.
- **Instructions:** in-memory bounded queue (`AI_QUEUE_MAX`, emits `ai:result` to `user:<id>`), concurrency `AI_MAX_CONCURRENCY`, result TTL `AI_JOB_TTL_SECONDS`; job ownership checked on `GET /ai/jobs/:id`; if `AI_API_KEY` is missing the job ends `status:'failed'` with `demoAvailable:true` (§7.3), and a demo result is returned **only** when the caller passed `demo=true`.
- **Done Criteria:** `tests/p4-ai.test.js`: job ids are unguessable (≥ 128 bits); user B cannot read user A's job; queue full → 429 `AI_QUEUE_FULL`; without a key and without `demo=true` the job is `failed` (no fake classification); with `demo=true` the result carries `mode:'demo'`.
- **Commit:** `P4-T3: async AI jobs`.

### P4-T4: Full suite, CI, docs
- **Files:** `.github/workflows/ci.yml` (new; Node 20, `npm ci`, `npm test`, `npm run qa:invariants`, `npm run build`), `tests/p4-e2e.test.js` (full lifecycle: citizen report with capture token → cluster → admin assign → collector completes in geofence → citizen confirms → public SLA shows it), `README.md` *(append: architecture summary, env table, runbook, release notes §9.2 in full)*, `docs/spec/*` *(mark phases done; do not rewrite the contract)*.
- **Done Criteria:** CI green on the PR; `npm test` runs all P1–P4 tests in under 3 minutes; coverage of the RBAC matrix is 100 % of registered routes.
- **Commit:** `P4-T4: end-to-end suite, CI, docs`.

### Phase 4 checkpoint
```
cd ecotrack/server && npm test && npm run qa:invariants && npm run qa:geo
cd ../client && npm run build
git tag phase-4-complete && git push -u origin feat/p4-accountability-qa --tags
```
Run `.agents/workflows/qa-audit.md` with `PHASE=4` and `FULL=1` (re-runs every earlier phase's checks).

---

## Rollback and merge notes
- Each phase is revertable on its own: migrations only **add** fields/indexes/collections. To roll a phase back: revert the merge commit; leftover fields are harmless; dropping new collections is manual and optional.
- Never run `migrate-pN` against production before a `mongodump`. Always run `--dry-run` first and paste its summary into the PR.
- If `main` moves while a phase is in review, merge `main` into the phase branch (not rebase) so reviewers' comments stay attached; re-run the QA workflow after any non-trivial conflict.
