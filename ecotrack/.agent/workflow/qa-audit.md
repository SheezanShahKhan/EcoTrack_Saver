---
description: Independent QA and security audit of one finished EcoTrack phase. Run in a FRESH session against the phase diff. Usage - set PHASE=1..4 (and FULL=1 to re-run earlier phases).
---

# QA and Security Audit (per phase)

You are the **reviewer**, not the author. You did not write this code. Do not fix anything in this session except to add a failing test that proves a finding. Report findings; the author fixes them in new commits and you re-run this workflow.

**Inputs:** `PHASE` (1-4). Optional `FULL=1`. Spec: `docs/spec/ARCHITECTURE.md` (§ numbers below), `docs/spec/IMPLEMENTATION_PLAN.md`, `AGENTS.md`.
**Rules:** never mock or skip a failing check to make it pass; never run commands against a production database; a check that could not be run is reported as `NOT RUN` (that counts as a failure for the gate). Run everything from the repo root unless a `cd` is shown.

## 0. Setup
```bash
set -u
export PHASE=${PHASE:?set PHASE=1..4}
git fetch origin
BASE=$(git merge-base origin/main HEAD); echo "base=$BASE head=$(git rev-parse --short HEAD)"
git status --porcelain            # PASS only if empty
git diff --stat $BASE..HEAD | tail -5
(cd ecotrack/server && npm ci) && (cd ecotrack/client && npm ci)
node -v                           # tests need >= 20
```
**Exit criteria:** clean tree, installs succeed. Any non-empty `git status` output = FAIL.

## 1. Static diff checks (all phases)

### 1.1 Secrets and env hygiene
```bash
git diff $BASE..HEAD | grep -nEi '^\+.*(api[_-]?key|secret|token|passw(or)?d|mongodb(\+srv)?://[^ ]*:[^ ]*@|BEGIN (RSA|PRIVATE)|ecb_[a-f0-9]{16,}|sk-[A-Za-z0-9]{20,})' | grep -vE '\.env\.example|tests?/|process\.env|env\.[A-Z_]+|passwordHash|currentPassword|placeholder|change-me' || echo "OK no secret-like additions"
git ls-files | grep -E '(^|/)\.env($|\.)' | grep -v '\.example$' && echo "FAIL tracked env file" || echo "OK no tracked .env"
git ls-files | grep -E '(^|/)(uploads|node_modules|dist)/' && echo "FAIL tracked artifacts" || echo "OK"
git log $BASE..HEAD -p -- . ':!*.lock' | grep -nE '^\+.*(JWT_SECRET|DEVICE_API_KEY|AI_API_KEY|CLOUDINARY_API_SECRET)\s*=\s*[^ ]{12,}' | grep -v example || echo "OK no secret values in history"
```
PASS: no hit that is not an obvious placeholder. Review every printed line manually.

### 1.2 Unintended edits to teammate files
```bash
git diff --name-status $BASE..HEAD | awk '$1=="M"{print $2}' > /tmp/modified.txt
cat /tmp/modified.txt
git diff $BASE..HEAD --numstat -- $(cat /tmp/modified.txt) | awk '{print $3": +"$1" -"$2}'
git diff $BASE..HEAD -w --stat | tail -1; git diff $BASE..HEAD --stat | tail -1   # whitespace-only churn check
```
PASS criteria:
- Every modified file is listed in the phase's *Files* lines in `IMPLEMENTATION_PLAN.md` (compare by eye or `grep -F`). A modified file that is not listed = FAIL.
- `-` (deleted) lines per modified teammate file ≤ 15 unless the task says otherwise; `routes/index.js` ≤ 40 changed lines per phase.
- The `-w` stat and the plain stat differ by ≤ 5 %. A bigger gap means reformatting = FAIL.
- Never modified at all: `ecotrack/server/seed.js` (except P1-T4 if a task says so), `models/Collector.js`, `config/db.js`.

### 1.3 Pure-MERN and dependency allow-list
```bash
git diff $BASE..HEAD -- ecotrack/server/package.json ecotrack/client/package.json | grep -E '^\+\s+"' 
git diff $BASE..HEAD -- '*.js' '*.jsx' | grep -nEi '^\+.*(from|require\()\s*.(redis|ioredis|bull|bullmq|amqplib|kafkajs|pg|mysql2?|sequelize|prisma|typeorm|@aws-sdk/client-sqs)' && echo FAIL || echo "OK no forbidden libs"
git ls-files | grep -E '\.(py|go|java|rb)$' && echo "FAIL foreign language" || echo OK
```
PASS: added packages ⊆ the allow-list for phases ≤ `PHASE` in `AGENTS.md` (P1: `sharp`, `cookie-parser`, `supertest`, `mongodb-memory-server`; P2: `node-cron`; P3: `vite-plugin-pwa`; P4: none). Anything else = FAIL.

### 1.4 RBAC and route registration
```bash
cd ecotrack/server
node --test tests/rbac-matrix.test.js          # exit 0 required
grep -nE "^r\.(get|post|put|patch|delete)\(" routes/*.js | grep -vE "authorize\(|admin\.|/auth/|/public/|/health|/bins/ingest" | head -40
cd ../..
```
PASS: the matrix test exits 0 (it asserts every registered route has a policy row and that each denied role gets 401/403). Review the grep output: every listed route must sit *after* `r.use(protect)` or be intentionally public (§3.12). New routers (`routes/ops.js`) must be mounted after `r.use(protect)`; `routes/publicOps.js` before it.
Also confirm: `git diff $BASE..HEAD -- ecotrack/server/middleware/auth.js` contains no weakened check (no removed `return next(httpError(...))`, no new bypass such as `if (process.env.NODE_ENV !== 'production')`).

### 1.5 Geo queries must use an index
```bash
cd ecotrack/server
grep -rnE "\\\$geoNear|\\\$nearSphere|\\\$geoWithin|\\\$near\b|\\\$geoIntersects|\\\$box|\\\$centerSphere" --include=*.js controllers services utils | grep -v node_modules
npm run qa:geo        # PHASE >= 2: scripts/qa/explain-geo.js; exit 0 required
cd ../..
```
PASS:
- Every `$geoNear` is the **first** pipeline stage and sets `key` (collections with one 2dsphere index still set it).
- `explain-geo` reports an index scan (`GEO_NEAR_2DSPHERE`, `IXSCAN`) for each geo query and **no `COLLSCAN`** over a seeded set of ≥ 5 000 documents.
- No `$box` against a `2dsphere` field, no `$where`, no unbounded `.find()` without `limit` in new controllers: `git diff $BASE..HEAD | grep -nE '^\+.*\.find\(' | grep -vE 'limit|findOne|lean\(\)\.limit'` must be empty or justified.

### 1.6 Syntax and build
```bash
cd ecotrack/server && for f in $(git diff --name-only $BASE..HEAD -- . | grep '\.js$' | sed 's#^ecotrack/server/##'); do [ -f "$f" ] && node --check "$f" || true; done; cd ../..
(cd ecotrack/client && npm run build)
```
PASS: no syntax error; Vite build exit 0; no new warnings of the form `is not exported by`.

### 1.7 Full automated suite
```bash
cd ecotrack/server && npm test; echo "exit=$?"; npm run qa:invariants 2>/dev/null; echo "invariants exit=$?"; cd ../..
```
PASS: `exit=0`, zero skipped tests (`grep -rn "\.skip\|\.todo\|only(" ecotrack/server/tests` must be empty), invariants exit 0 (PHASE ≥ 2). Also run `npm test` twice: results must be identical (no order dependence).

---

## 2. Phase-specific adversarial tests
For each case: write the request as a `supertest` test in `ecotrack/server/tests/qa/p<PHASE>-adversarial.test.js` **if the author's suite does not already contain an equivalent**, run it, and record PASS/FAIL. A case with no matching test and no way to run it is `NOT RUN`.
Helper: log in through the real `/api/auth/login` route using the seeded accounts or users created with the real model.

### PHASE 1: Data and Security Core
| # | Attack | Expected |
|---|---|---|
| 1.1 | Citizen B calls `GET /api/reports/<A's id>` | 403 or 404; body has no A email/phone |
| 1.2 | Citizen calls `GET /api/admin/reports`, `GET /api/admin/users`, `POST /api/bins`, `GET /api/collector/tasks` | 403 each |
| 1.3 | Collector calls `PATCH /api/admin/reports/:id/assign` | 403 |
| 1.4 | `POST /api/auth/login` with `{ "email": {"$gt": ""}, "password": "x" }` | 400/401, never a token |
| 1.5 | `GET /api/admin/reports?status[$ne]=x&search=.*` | 200 with literal handling or 400; never returns everything via operator; no regex DoS (completes < 1 s with `(a+)+$`) |
| 1.6 | Re-review a `Rejected` or `Approved` report | 400 and status unchanged |
| 1.7 | Upload an HTML file named `x.jpg` with `Content-Type: image/jpeg`, a PNG named `x.jpg`, a 0-byte file, a GIF, an SVG, a JPEG with trailing `<script>alert(1)</script>` | HTML/GIF/SVG/0-byte → 415 `INVALID_IMAGE`; PNG and polyglot are stored as clean JPEG; stored bytes contain no `<script` (`grep -c '<script' uploads/*` = 0) |
| 1.8 | Upload a decompression bomb (e.g. 60 000 × 60 000 px 1-bit PNG generated in-test) | 415 within 3 s, process RSS growth < 200 MB |
| 1.9 | Upload a JPEG with EXIF GPS | stored file has no EXIF (`sharp(file).metadata().exif` undefined) |
| 1.10 | `GET /uploads/../.env`, `/uploads/%2e%2e/server.js`, `/uploads/a.html`, `/uploads/` | 404 (or 403); never file content; headers on a real image include `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox` |
| 1.11 | Same photo submitted twice by one citizen, then by another | flags `duplicate-image`, then `duplicate-image-other-user`; `capture.verified` false when blocking flags set |
| 1.12 | Two reports 3 000 km apart within 2 minutes by one user | `impossible-travel` flag |
| 1.13 | Bin ingest: unknown key, key of bin A for bin B, **revoked** key, legacy global key (default config) | all 401 `DEVICE_KEY_INVALID` with an identical body and similar latency (± 30 ms median over 50 calls) |
| 1.14 | Ingest `fillPercentage: 0` | stored as 0 (not null/ignored) |
| 1.15 | Oscillating sensor 20→85→20→85→20 inside 30 min | `fault` set; at most **one** collector notification total |
| 1.16 | Refresh: replay an old refresh cookie (after grace), replay within 10 s, use after `logout`, use after `logout-all`, use for a deactivated user, call refresh with `Origin: https://evil.example` | `REFRESH_REUSED` (family revoked, newest token also dead), `REFRESH_RACE`, 401, 401, 401, 403 `ORIGIN_FORBIDDEN` |
| 1.17 | Access token issued before `logout-all` (old `tokenVersion`) on any route and on the socket handshake | 401 / handshake refused |
| 1.18 | 11 failed logins for one email in 15 min; then a different email from the same IP | 11th → 429 `RATE_LIMITED`; other email OK |
| 1.19 | Spoof `X-Forwarded-For` to dodge the limiter with `TRUST_PROXY=0` | still limited |
| 1.20 | `PATCH /api/auth/profile` changing password without/with wrong `currentPassword` | 400/401, password unchanged |
| 1.21 | Seed regression: `npm run seed` on an empty DB, then log in as all three seed accounts | all succeed; `BIN-001..004` exist |
| 1.22 | `NODE_ENV=production node server.js` with no `JWT_SECRET` | exit ≠ 0 naming `JWT_SECRET` |
Client manual (browser, record result): login → reload (still logged in) → delete cookie → next action returns to login; stop the API → UI shows errors but **does not log out**; `localStorage` has no `eco_token` and no access token.

### PHASE 2: Workflow and Operations
| # | Attack | Expected |
|---|---|---|
| 2.1 | Collector completes a task with proof GPS 500 m from the incident | 422 `GEOFENCE_FAILED` with `distanceM`; incident unchanged |
| 2.2 | Completion with no GPS fields; with `accuracy` 500 m | 422 `GEOFENCE_NO_GPS` / `GPS_ACCURACY_LOW` |
| 2.3 | Collector B completes collector A's task | 403/404 |
| 2.4 | Complete the same task twice (new `clientRequestId`) | 409 `ALREADY_COMPLETED`; `completedCount` unchanged |
| 2.5 | 20 concurrent `assign` calls for one incident to different collectors | exactly one 200, the rest 409; member reports all point to the winner |
| 2.6 | Illegal transitions: `Pending → Completed`, `Rejected → Approved`, `Completed → Assigned`, `Pending Verification → In Progress` | 409 `INVALID_TRANSITION` (400 on legacy routes) |
| 2.7 | Citizen who is not a member of the incident calls verify/reopen; owner calls after 24 h; owner reopens 11× in 24 h | 403/404; 409 `VERIFICATION_WINDOW_CLOSED`; 429 on the 11th |
| 2.8 | Run `finalize` sweep twice; run `escalate` sweep twice | `completedCount` +1 only once; one escalation notification only |
| 2.9 | 10 simultaneous reports within 20 m, same category | one incident, `reportCount` 10, no duplicate incident (`npm run qa:invariants`) |
| 2.10 | Queue request with `lat=abc`, `lat=91`, missing coords | 400/422; no stack trace in body |
| 2.11 | `GET /api/collector/route` with 12 stops | ≥ 3 Google Maps URLs, each ≤ 2 048 chars with ≤ 3 waypoints + 1 destination; `/route.gpx` parses as XML |
| 2.12 | Collector reads another collector's pickups; completes a `Cancelled` pickup | 403/404; 409 |
| 2.13 | Socket: collector A joins; admin assigns an incident to collector B | A receives nothing; B receives `incident:update`; unauthenticated connect refused |
| 2.14 | Legacy contract check: `PATCH /admin/reports/:id/assign` with old payload | same status code and response keys as on `main` (diff the key sets from a run against `git stash`/`main`) |
Scripted checks: `npm run qa:invariants` exit 0; deliberately drift one member report in a scratch DB and confirm it exits non-zero, then that `reconcileSweep` repairs it.

### PHASE 3: Field Resilience
| # | Attack | Expected |
|---|---|---|
| 3.1 | Submit with an **expired** CaptureToken (fast-forward `expiresAt` in DB) | `CAPTURE_TOKEN_INVALID` |
| 3.2 | **Reuse** a consumed token; 2 concurrent submits with one token | second/loser gets `CAPTURE_TOKEN_INVALID`; exactly one record created |
| 3.3 | Token from user A used by user B; `purpose:'report'` token used for completion; token for task X used for task Y | `CAPTURE_TOKEN_INVALID` each |
| 3.4 | No token with `CAPTURE_TOKEN_MODE=enforce` / `report-only` | enforce: not `verified`, rejected where §4.2 says; report-only: accepted with `no-token` flag |
| 3.5 | Token request rate (61 in an hour) | 429 |
| 3.6 | Idempotency: same `clientRequestId` posted twice (second after response loss) | one record; 2nd response `replayed:true` and the same body ids |
| 3.7 | Pagination: 125 docs, 20 sharing one `createdAt`, `limit=50` | pages of 50/50/25; union has 125 unique ids; no gap or duplicate; last page `hasMore:false` |
| 3.8 | `limit=0`, `-1`, `501`, `abc`; tampered cursor; cursor from another endpoint; cursor after the row was deleted | 400/422 for first four and `CURSOR_INVALID`; deleted-row cursor still works |
| 3.9 | Viewport: `bbox` with NaN, `e<=w`, `s>=n`, lat 91, span > `MAP_MAX_SPAN_DEGREES`, antimeridian (`w=170,e=-170`), exactly `limit` vs `limit+1` matches | `BBOX_INVALID`/`VIEWPORT_TOO_LARGE` where §3.9 says; antimeridian returns both sides; `truncated` false vs true |
| 3.10 | Citizen calls `/map/reports`; collector calls `/map/reports` | 403 each (admin only); collector `/map/incidents` returns only allowed data |
| 3.11 | `npm run qa:geo` | index scan for all three map queries |
Client/PWA manual script (Chrome DevTools; record each result):
1. `npm run build && npm run preview` in `ecotrack/client`; Lighthouse "installable" passes; `dist/sw.js` exists.
2. Log in as collector, open a task (token prefetched). DevTools → Network → **Offline**. Complete the task with a photo → toast "Saved offline"; banner shows 1 pending.
3. Reload while offline: shell loads; task list shows the **snapshot** with a "stale" marker; no `/api` response is served from Cache Storage (`caches.keys()` contains no entry with `/api` or `/uploads` URLs).
4. Go **Online** → exactly one `POST .../complete` in the Network tab; banner clears; the task shows Pending Verification. Repeat while throttling and cancelling the response mid-flight: still exactly one record server-side.
5. Queue an item, then **log out** and log in as another user: no upload is sent for the first user's item; IndexedDB `ecotrack-offline` has no records of user A after logout.
6. Queue an item, make the server return 422 `GEOFENCE_FAILED` (move the fake GPS in Sensors panel): item becomes a **conflict** with reason and a Discard button; no retry loop.
7. Compression: capture/upload a 12 MP image; the request payload is ≤ ~600 KB and ≤ 1600 px longest edge; a corrupt image falls back to the original without blocking submission.

### PHASE 4: Public Accountability, Async, QA
| # | Attack | Expected |
|---|---|---|
| 4.1 | `GET /api/public/sla` unauthenticated; deep-scan JSON keys/values | 200; no `email|phone|citizen|user|photo|address` keys, no precise coordinates, no emails/phones in any string |
| 4.2 | Area with 3 incidents (< `PUBLIC_MIN_GROUP_SIZE`) | omitted and counted in `suppressed`; area name absent from the response |
| 4.3 | 61 requests/min | 429 `RATE_LIMITED`; `Cache-Control: public, max-age=60` on 200 |
| 4.4 | `POST /api/ai/jobs` with a polyglot, a 20 MB file, no auth, collector role | 415, 413, 401, 403 |
| 4.5 | User B reads user A's job id; guess 100 random ids | 403/404; never 200 |
| 4.6 | `AI_API_KEY` unset, no `demo=true` | job `status:'failed'` with `demoAvailable:true` (`AI_UNAVAILABLE`); **no classification result fabricated**. With `demo=true`: result has `mode:'demo'` |
| 4.7 | Flood the queue beyond `AI_QUEUE_MAX` | 429 `AI_QUEUE_FULL`; server stays responsive; memory bounded |
| 4.8 | Geocode: 20 distinct coordinates | calls to the (local test) geocoder spaced ≥ 1 s apart; repeated coordinate = 0 extra calls; geocoder 500 → address `null`, entry `failed` with back-off; `GEOCODE_WORKER` unset → no worker started |
| 4.9 | Two app instances both with `GEOCODE_WORKER=true` | documented as unsupported; README states one instance (grep) |
| 4.10 | `GET /api/geo/reverse?lat=999` / NaN | 400/422 |
| 4.11 | End-to-end lifecycle test (`tests/p4-e2e.test.js`) | passes without any skipped step |
| 4.12 | `.github/workflows/ci.yml` runs `npm ci`, `npm test`, `npm run qa:invariants`, client build on Node 20 | file exists; `yq`/visual check; no secrets in it |
With `FULL=1`: re-run sections 1 and 2 for phases 1-3 on the final HEAD.

---

## 3. Report and gate
Write `docs/qa/phase-<PHASE>-report.md` (create the folder) with:
- the commit hash audited, the command outputs for sections 1.1-1.7 (trimmed), and the table of section 2 with `PASS` / `FAIL` / `NOT RUN` per row;
- every finding as: severity (`blocker`, `major`, `minor`), file:line, what is wrong, a failing test or command that shows it.

**Gate (all must hold to merge the phase):**
```bash
# 0 blockers, 0 majors, 0 NOT RUN in the report
grep -cE '\| *(FAIL|NOT RUN) *\|' docs/qa/phase-${PHASE}-report.md   # must print 0
cd ecotrack/server && npm test && cd ../client && npm run build       # both exit 0
git status --porcelain                                                 # empty (only the report may be new and committed)
```
- **PASS:** every command above exits 0, zero `FAIL`/`NOT RUN`, zero blocker/major findings. Minor findings go to the PR description.
- **FAIL:** anything else. Do not merge; author fixes in new commits and the workflow is re-run from step 0 in a **new** session.
- Never edit application code in the audit session. The only files you may commit are `docs/qa/phase-<n>-report.md` and tests under `ecotrack/server/tests/qa/`.
