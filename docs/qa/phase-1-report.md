# QA and Security Audit Report — Phase 1

- **Branch:** `feat/p1-data-security-core`
- **Commit Audited:** `b1a79607588533e4f259510cd1f5b5fe1743db89` (`b1a7960`, tag `phase-1-complete`)
- **Base (`merge-base origin/main HEAD`):** `48c9cf407439088bb934378aa2b1a15f2d3acd09`
- **Node.js:** `v20.19.5`
- **Gate Result:** **PASS** (0 blockers, 0 majors, 0 FAIL, 0 NOT RUN in Section 2 table; 2 minor findings noted)

---

## Section 0 — Setup

- `git fetch origin`: exited 0
- `git status --porcelain`: empty (clean working tree before adding `ecotrack/server/tests/qa/p1-adversarial.test.js` and this report)
- `git diff --stat $BASE..HEAD | tail -5`: `61 files changed, 5492 insertions(+), 143 deletions(-)`
- `(cd ecotrack/server && npm ci) && (cd ecotrack/client && npm ci)`: exited 0 (`282` server packages, `203` client packages)
- `node -v`: `v20.19.5` (>= 20)

---

## Section 1 — Static Diff Checks

### 1.1 Secrets and env hygiene — PASS
- No real secrets or credentials added in code or git history (`$BASE..HEAD`). Matches in diff are `.env.example` placeholders, `env.js` validation, and test fixtures.
- `git ls-files | grep -E '(^|/)\.env($|\.)' | grep -v '\.example$'`: `OK no tracked .env`
- `git ls-files | grep -E '(^|/)(uploads|node_modules|dist)/'`: `OK`

### 1.2 Unintended edits to teammate files — PASS
- Modified files (`26` total, including `package-lock.json` and `README.md`) all map to Phase 1 tasks in `ecotrack/docs/specs/IMPLEMENTATION_PLAN.md`.
- Deleted lines (`-`) per modified teammate file are all `<= 15` (`adminController.js` has `-15`, all others `< 15`).
- `ecotrack/server/routes/index.js`: `+15 -8` (`23` changed lines `<= 40`).
- Never-modified files (`ecotrack/server/seed.js`, `models/Collector.js`, `config/db.js`): untouched.
- Whitespace diff check: `-w` (`5476 insertions, 127 deletions`) vs plain (`5492 insertions, 143 deletions`) — `16` lines difference (`~0.28% <= 5%`).

### 1.3 Pure-MERN and dependency allow-list — PASS
- Added server dependencies: `cookie-parser`, `sharp` (and `jsonwebtoken` already present).
- Added server devDependencies: `mongodb-memory-server`, `supertest`.
- Client `package.json`: unchanged.
- Forbidden libraries check: `OK no forbidden libs`.
- Foreign language files check: `OK`.

### 1.4 RBAC and route registration — PASS
- `RBAC deny-matrix` suite (`tests/rbac-matrix.test.js`): exited 0; covers 100% of registered `/api` routes and asserts 401/403 for denied roles.
- Unmatched route grep: `/notifications`, `/notifications/read-all`, `/notifications/:id/read`, `/geo/reverse`, `/ai/status`, `/reports/:id` — all sit after `r.use(protect)` in `ecotrack/server/routes/index.js` and `/reports/:id` enforces role/ownership checks inside `getReport`.
- `git diff $BASE..HEAD -- ecotrack/server/middleware/auth.js`: only adds `tokenVersion` check (`if ((payload.tv ?? 0) !== (user.tokenVersion ?? 0)) throw httpError(401, 'Session expired');`); no weakened checks or bypasses.

### 1.5 Geo queries must use an index — PASS (N/A for P1)
- No geo query operators (`$geoNear`, `$nearSphere`, `$geoWithin`, etc.) in `controllers/`, `services/`, `utils/` (`qa:geo` is Phase 2+).
- No unbounded `.find()` additions without `limit` in new/modified controllers.

### 1.6 Syntax and build — PASS
- `node --check` on all added/modified `.js` files in `ecotrack/server`: exited 0.
- `cd ecotrack/client && npm run build`: exited 0 (`2346` modules transformed, built in `4.99s`, no `is not exported by` warnings).

### 1.7 Full automated suite — PASS
- `grep -rn "\.skip\|\.todo\|only(" ecotrack/server/tests`: empty (`OK no skipped tests`).
- `npm test` run twice before adding QA tests: both runs `37/37` passed (`0` failed, `0` skipped), identical results.
- `npm test` run after adding `ecotrack/server/tests/qa/p1-adversarial.test.js`: `53/53` passed (`11` suites, `0` failed, `0` skipped).

---

## Section 2 — Phase 1 Adversarial Tests

Tests verified across existing Phase 1 suites (`tests/p1-*.test.js`, `tests/rbac-matrix.test.js`, `tests/env.test.js`) and `ecotrack/server/tests/qa/p1-adversarial.test.js`.

| # | Attack | Result | Evidence |
|---|---|---|---|
| 1.1 | Citizen B calls `GET /api/reports/<A's id>` | PASS | `p1-adversarial.test.js` (`403`, no A email/phone in body) |
| 1.2 | Citizen calls `GET /api/admin/reports`, `GET /api/admin/users`, `POST /api/bins`, `GET /api/collector/tasks` | PASS | `rbac-matrix.test.js` (`403` for citizen on each) |
| 1.3 | Collector calls `PATCH /api/admin/reports/:id/assign` | PASS | `rbac-matrix.test.js` (`403` for collector) |
| 1.4 | `POST /api/auth/login` with `{ "email": {"$gt": ""}, "password": "x" }` | PASS | `p1-adversarial.test.js` (`400/401/422`, no token returned) |
| 1.5 | `GET /api/admin/reports?status[$ne]=x&q=.*` and ReDoS `q=(a+)+$` | PASS | `p1-bugfixes.test.js` & `p1-adversarial.test.js` (`< 1s`, literal regex) |
| 1.6 | Re-review a `Rejected` or `Approved` report | PASS | `p1-bugfixes.test.js` & `p1-adversarial.test.js` (`400`, status unchanged) |
| 1.7 | Upload HTML as `image/jpeg`, PNG as `.jpg`, 0-byte, GIF, SVG, JPEG polyglot | PASS | `p1-uploads.test.js` & `p1-adversarial.test.js` (see Minor #1) |
| 1.8 | Upload 60 000 × 60 000 px 1-bit PNG decompression bomb | PASS | `p1-adversarial.test.js` (`415`, `< 3s`, RSS delta `< 200 MB`) |
| 1.9 | Upload JPEG with EXIF GPS | PASS | `p1-uploads.test.js` (`sharp(file).metadata().exif === undefined`) |
| 1.10 | `GET /uploads/../.env`, `/uploads/%2e%2e/server.js`, `/uploads/a.html`, `/uploads/`; headers on real image | PASS | `p1-uploads.test.js` & `p1-adversarial.test.js` (`404`, `nosniff`, `sandbox`) |
| 1.11 | Same photo submitted twice by one citizen, then by another | PASS | `p1-uploads.test.js` (`duplicate-image`, `duplicate-image-other-user`, `verified: false`) |
| 1.12 | Two reports 3 000 km apart within 2 minutes by one user | PASS | `p1-adversarial.test.js` (`impossible-travel` flag set) |
| 1.13 | Bin ingest: unknown, cross-bin, revoked, legacy global key | PASS | `p1-bins.test.js` & `p1-adversarial.test.js` (`401 DEVICE_KEY_INVALID`, identical body, median spread `<= 30 ms` over 50 calls) |
| 1.14 | Ingest `fillPercentage: 0` | PASS | `p1-bugfixes.test.js` & `p1-bins.test.js` (`0` stored) |
| 1.15 | Oscillating sensor 20→85→20→85→20 inside 30 min | PASS | `p1-bins.test.js` & `p1-adversarial.test.js` (`fault.state === 'oscillating'`, `<= 1` collector notification; see Minor #2) |
| 1.16 | Refresh: after grace, within grace, after `logout`, after `logout-all`, deactivated user, evil `Origin` | PASS | `p1-auth.test.js` & `p1-adversarial.test.js` (`REFRESH_REUSED`, `REFRESH_RACE`, `401`, `401`, `401`, `403 ORIGIN_FORBIDDEN`) |
| 1.17 | Access token issued before `logout-all` on HTTP route and socket handshake | PASS | `p1-auth.test.js` (`401`) & `p1-adversarial.test.js` (socket refused `Unauthorized`) |
| 1.18 | 11 failed logins for one email in 15 min; different email from same IP | PASS | `p1-ratelimit.test.js` (`429 RATE_LIMITED`; other email `200`) |
| 1.19 | Spoof `X-Forwarded-For` to dodge IP-keyed login limiter with `TRUST_PROXY=0` | PASS | `p1-adversarial.test.js` (`429 RATE_LIMITED`) |
| 1.20 | `PATCH /api/auth/profile` changing password without/with wrong `currentPassword` | PASS | `p1-bugfixes.test.js` & `p1-adversarial.test.js` (rejected, old password still works) |
| 1.21 | Seed regression: `seed.js` on empty DB, 3 seed logins, `BIN-001..004` | PASS | `p1-adversarial.test.js` (all 3 logins `200`, `BIN-001..004` present) |
| 1.22 | `NODE_ENV=production node server.js` with no `JWT_SECRET` | PASS | `p1-adversarial.test.js` (exit non-zero, stderr names `JWT_SECRET`) |

### Client Manual Verification Note
- Interactive browser checks (reload persistence, cookie deletion redirect, API-down error handling without logout, `localStorage` inspection for absence of `eco_token`) were **not run** in this headless CLI audit session. `ecotrack/client` production build passed (`vite build` exit 0).

---

## Findings

1. **[minor]** `ecotrack/server/middleware/upload.js:6` — `multer` `fileFilter` rejects non-JPEG/PNG/WebP MIME types (such as `image/gif` or `image/svg+xml`) with HTTP `400` (`Only JPEG, PNG or WebP images are allowed`) without `code: 'INVALID_IMAGE'`, whereas disguised uploads (`Content-Type: image/jpeg`) reach `imageGuard` and return `415 INVALID_IMAGE`. Both block the upload safely before storage.
   - Repro: `POST /api/reports` with `Content-Type: image/gif` returns `400` instead of `415`.
2. **[minor]** `ecotrack/server/controllers/adminController.js:58` — `listReports` reads `req.query.q` rather than `req.query.search` (Section 2.5 uses `search=` in the example URL). `q` is properly coerced via `str()` and escaped via `escapeRegex()`.
   - Repro: `GET /api/admin/reports?search=.*` ignores `search`; `GET /api/admin/reports?q=.*` filters literally.

---

## Gate Verification

- `grep -cE '\| *(FAIL|NOT RUN) *\|' docs/qa/phase-1-report.md` -> `0`
- `cd ecotrack/server && npm test` -> exit `0` (`53/53` passed)
- `cd ecotrack/client && npm run build` -> exit `0`
- Blockers: `0`, Majors: `0`, Minors: `2`
- **Overall Gate: PASS**
