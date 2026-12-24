# Crescent — Final Production Security & Readiness Audit

**Date:** 2026-12-25  
**Baseline Commit:** `252df1a` (`origin/main`)  
**Audit Type:** Read-Only Security & Production Readiness Investigation  
**CI Baseline:** GitHub Actions Run `51651535811` (**PASS** across build, Prisma migrations `0000`–`0005`, 7 Backend QA batches, and 16 Playwright browser tests)

---

## 1. Executive Summary & Audit Area Matrix

Crescent demonstrates strong core application security: server-backed JWT session revocation, strict RBAC & multi-provider IDOR isolation, PostgreSQL advisory-lock concurrency protection on bookings/refunds, provider-independent payment signature/webhook verification, durable `NotificationOutbox` delivery with a standalone compiled worker, Pino structured logging with sensitive-field redaction, and paginated/indexed Admin APIs.

**Zero P0 (Critical) blockers** were found in the core application logic. However, **2 P1 (High)**, **5 P2 (Medium)**, and **3 P3 (Low)** findings remain before live multi-user or multi-instance production launch.

| # | Audit Area | Status | Key Observation |
|---|---|---|---|
| 1 | Authentication, Session Revocation & Account Recovery | **PASS WITH P2** | Server-side `Session` revocation on logout, password change/reset, suspension, and role change verified (`10/10` QA); `PUT /api/auth/forgot-password` lacks rate limiting & hashes reset tokens in plaintext |
| 2 | API Authorization, RBAC & Multi-Provider Isolation | **PASS** | `ADMIN` vs `SUPER_ADMIN`, `PROVIDER`, `STAFF`, and `CUSTOMER` isolation verified (`qa-admin-superadmin`, `qa-multi-provider-isolation`, `qa-admin-scalability`) |
| 3 | Rate Limiting & Abuse Prevention | **PASS WITH P1** | In-memory `Map` rate limiter works for single-instance deployment, but resets on restart, never evicts expired keys, trusts `x-forwarded-for`, and cannot share state across replicas |
| 4 | File Upload Validation & Secure File Serving | **PASS WITH P1/P2** | Magic-byte MIME validation & path-traversal protection verified (`qa-phase-a`); `GET /api/uploads/[...path]` serves `verifications` files without auth and `docker-compose.yml` lacks a persistent upload volume |
| 5 | Payment Verification, Webhooks & Idempotency | **PASS (SANDBOX/MOCKED)** | Signature verification, `pg_advisory_xact_lock`, currency guard, and `SandboxGateway` `NODE_ENV=production` block verified; live Stripe/Razorpay credentials intentionally paused |
| 6 | Notification Outbox & Production Worker Recovery | **PASS** | Atomic transactional enqueue, `FOR UPDATE SKIP LOCKED`, exponential backoff, `DEAD` transition, lease recovery (`recoverAbandonedOutboxEvents`), and standalone Docker worker verified |
| 7 | Database Connection Management, Backups & Restoration | **PASS WITH P2** | Prisma `0000`–`0005` migrations & `pg_dump`/`psql` restore onto disposable DB verified; `backup-db.ps1`/`restore-db.ps1` are Windows PowerShell scripts and `restore-db.ps1` has no confirmation prompt |
| 8 | Environment Variables, Secret Protection & Config | **PASS WITH P2** | `src/lib/env.ts` verified failing fast in `NODE_ENV=production` when `DATABASE_URL` or `AUTH_SECRET` (<32 chars) is missing; `docker-compose.yml` hardcodes default Postgres password |
| 9 | Logging, Monitoring & Error Handling | **PASS** | Pino JSON logger redacts secrets/cookies/tokens (`src/lib/logger.ts`), `x-request-id` correlation active, optional `SENTRY_DSN` safely gated |
| 10 | Docker Production Application & Worker Config | **PASS WITH P2** | Multi-stage `Dockerfile` builds standalone `server.js` + `dist-worker/scripts/notification-worker.js` without `tsx`; `docker-compose.yml` lacks `HEALTHCHECK` directives and persistent `/app/storage` volume |

---

## 2. Detailed Findings

### P1-01 — Unauthenticated Serving of Verification Documents & Public Cache Header
- **Severity:** P1 — High
- **Evidence:** `GET /api/uploads/[...path]` validates folder membership (`ALLOWED_UPLOAD_FOLDERS` includes `"verifications"`), filename regex, and magic bytes, then returns the file with `Cache-Control: public, max-age=31536000, immutable` and no `requireAuth()` check.
- **Affected Files:**
  - `src/app/api/uploads/[...path]/route.ts` (lines 12–53)
  - `src/lib/storage.ts` (lines 5–11)
- **Reproduction Method:** Upload a PDF with `folder="verifications"` via `POST /api/upload`, copy the returned `/api/uploads/verifications/<ts>-<uuid>.pdf` URL, and fetch it in an unauthenticated browser or `curl` session; HTTP `200` is returned with `Cache-Control: public`.
- **Business/Security Impact:** Provider identity/business license documents could be cached by intermediate proxies/CDNs or downloaded without authentication if a URL leaks.
- **Recommended Fix:** Require authentication (`requireAuth()`) and `ADMIN`/`SUPER_ADMIN` or uploader ownership when `folder === "verifications"`, and set `Cache-Control: private, no-store` for sensitive folders.
- **Verification Required:** Automated test confirming unauthenticated `GET /api/uploads/verifications/...` returns `401` and unauthorized customers receive `403`, while public `services`/`categories`/`avatars` images still render `200`.

### P1-02 — In-Memory Rate Limiter Limitations (Single-Node Only, Unbounded Map, Spoofable Header)
- **Severity:** P1 — High (for multi-instance / internet-facing deployment)
- **Evidence:** `src/lib/rate-limit.ts` stores counters in a process-local `Map<string, { count: number; resetAt: number }>` with no TTL pruning and reads `x-forwarded-for` directly without trusted-proxy validation.
- **Affected Files:**
  - `src/lib/rate-limit.ts` (lines 1–31)
  - `src/app/api/auth/login/route.ts` (line 15)
  - `src/app/api/auth/forgot-password/route.ts` (line 15)
- **Reproduction Method:** Send requests with rotating `X-Forwarded-For: 1.2.3.<n>` headers to `POST /api/auth/login` or `POST /api/auth/forgot-password`; each spoofed IP receives a fresh bucket, and expired entries remain in `store` until the same key is reused.
- **Business/Security Impact:** Rate limits can be bypassed via `X-Forwarded-For` spoofing if the reverse proxy does not overwrite the header, counters reset on container restart, and multi-replica deployments multiply allowed brute-force attempts by replica count.
- **Recommended Fix:**
  1. Ensure Nginx/Cloudflare strips and overwrites `X-Forwarded-For` / `X-Real-IP`.
  2. Add periodic pruning of expired entries in `src/lib/rate-limit.ts` to bound memory.
  3. **Redis Recommendation:** Keep in-memory rate limiting for single-instance deployment; introduce a Redis-backed rate limiter (`RATE_LIMIT_DRIVER=redis`) **only** when scaling horizontally to multiple web replicas.
- **Verification Required:** Unit/integration test for map pruning and reverse-proxy IP header config verification.

---

### P2-01 — Ephemeral Upload Storage in Docker Compose (`app` Container)
- **Severity:** P2 — Medium
- **Evidence:** `docker-compose.yml` defines `postgres_data` volume for PostgreSQL, but mounts no volume for `/app/storage` on the `app` service. `src/lib/storage.ts` writes uploaded files to `./storage/uploads/`.
- **Affected Files:**
  - `docker-compose.yml` (lines 20–40)
  - `src/lib/storage.ts`
- **Reproduction Method:** Upload a service image in the `app` container, run `docker compose up -d --build app`, and request the previously uploaded `/api/uploads/...` URL; the file is lost (`404`).
- **Business/Security Impact:** User-uploaded service photos, avatars, and verification documents are permanently lost on container recreation or image upgrade.
- **Recommended Fix:** Mount a named Docker volume (e.g., `uploads_data:/app/storage`) on `app` in `docker-compose.yml`, or configure an object-storage driver (S3/R2) in `src/lib/storage.ts` before production launch.
- **Verification Required:** Upload a file in Docker, recreate the `app` container, and verify the file remains accessible (`200`).

### P2-02 — Password Reset Token Stored Plaintext & `PUT` Endpoint Unthrottled
- **Severity:** P2 — Medium
- **Evidence:** `POST /api/auth/forgot-password` stores `resetToken` directly in `User.resetToken`, and `PUT /api/auth/forgot-password` does not call `checkRateLimit()`.
- **Affected Files:**
  - `src/app/api/auth/forgot-password/route.ts` (lines 31–36, 61–96)
- **Reproduction Method:** Send repeated `PUT /api/auth/forgot-password` guesses; no `429` rate limit is enforced.
- **Business/Security Impact:** Database read exposure leaks active reset tokens; unthrottled `PUT` allows automated token-guessing attempts (mitigated somewhat by 192-bit `randomBytes(24)` entropy and 1-hour expiry).
- **Recommended Fix:** Store `SHA-256(resetToken)` in `User.resetToken` and add `checkRateLimit(\`reset:${ip}\`, 10, 60_000)` to `PUT /api/auth/forgot-password`.
- **Verification Required:** Update `qa-session-security.ts` to verify hashed token reset and `429` throttling.

### P2-03 — Hardcoded Default PostgreSQL Credentials & Exposed DB Port in `docker-compose.yml`
- **Severity:** P2 — Medium
- **Evidence:** `docker-compose.yml` hardcodes `POSTGRES_USER: truelysell`, `POSTGRES_PASSWORD: truelysell_secret`, and binds `"5433:5432"` on the host.
- **Affected Files:**
  - `docker-compose.yml` (lines 6–12, 30, 48)
- **Reproduction Method:** Inspect `docker-compose.yml`.
- **Business/Security Impact:** Using default Compose credentials in production exposes the database if port `5433` is reachable externally.
- **Recommended Fix:** Parameterize `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB` via `${...}` environment variables in `docker-compose.yml`, and remove public host port `5433:5432` in production overrides (keep DB internal to the Docker network).
- **Verification Required:** `docker compose config` validation with production `.env`.

### P2-04 — Missing Docker `HEALTHCHECK` on `app` and `worker` Services
- **Severity:** P2 — Medium
- **Evidence:** `postgres` has a `pg_isready` `healthcheck` in `docker-compose.yml`, while `app` and `worker` have no `HEALTHCHECK` in `Dockerfile` or `docker-compose.yml`.
- **Affected Files:**
  - `Dockerfile`
  - `docker-compose.yml`
- **Reproduction Method:** `docker inspect --format '{{.State.Health}}' truelysell-app` returns `<nil>`.
- **Business/Security Impact:** Container orchestrators cannot automatically detect a hung Node.js event loop or stalled worker process.
- **Recommended Fix:** Add a `healthcheck` hitting `http://127.0.0.1:3000/api/health` on `app`, and a lightweight liveness heartbeat check for `worker`.
- **Verification Required:** `docker compose ps` shows `(healthy)` status for `app`.

### P2-05 — Platform-Specific Backup/Restore Scripts & Destructive Restore Without Prompt
- **Severity:** P2 — Medium
- **Evidence:** `scripts/backup-db.ps1` and `scripts/restore-db.ps1` are PowerShell scripts targeting `truelysell-postgres`, and `restore-db.ps1` immediately pipes SQL into the active `truelysell` database without confirmation. Backup/restore parity was previously demonstrated manually via `pg_dump`/`psql` onto a disposable database (`docs/CRESCENT_PRODUCTION_MODE_VALIDATION.md`), not via `restore-db.ps1` on Linux.
- **Affected Files:**
  - `scripts/backup-db.ps1`
  - `scripts/restore-db.ps1`
- **Reproduction Method:** Inspect `scripts/restore-db.ps1`.
- **Business/Security Impact:** Linux production hosts cannot run `.ps1` scripts natively without `pwsh`, and an accidental invocation of `restore-db.ps1` overwrites the live database without confirmation.
- **Recommended Fix:** Add bash equivalents (`backup-db.sh` / `restore-db.sh`) with `--confirm` / target-DB flags and automated post-restore row-count verification.
- **Verification Required:** Run `backup-db.sh` and `restore-db.sh` against a disposable database.

---

### P3-01 — Live External Payment, SMTP, and SMS Channels Remain Unverified Externally
- **Severity:** P3 — Low (Expected / Intentionally Deferred)
- **Evidence:** `STRIPE_SECRET_KEY`, `RAZORPAY_KEY_ID`, `SMTP_HOST`, and `TWILIO_ACCOUNT_SID` are unset; `SandboxGateway` is strictly blocked in `NODE_ENV=production`.
- **Affected Files:** `.env.example`, `src/lib/payments/`, `src/lib/email.ts`
- **Recommended Fix:** Configure live/test-mode merchant and SMTP credentials when ready for staging cutover, and run `qa-payment-audit-tests.ts` + webhook delivery tests against real provider sandboxes.

### P3-02 — 18 Non-Blocking ESLint Warnings (`react-hooks/exhaustive-deps` & `@next/next/no-img-element`)
- **Severity:** P3 — Low
- **Evidence:** `npm run lint` passes with `0` errors and `18` warnings across admin/dashboard client components and `<img>` tags.
- **Recommended Fix:** Clean up hook dependency arrays and migrate `<img>` tags to `next/image` incrementally.

### P3-03 — Notification Worker Lacks Dedicated HTTP Health Endpoint
- **Severity:** P3 — Low
- **Evidence:** `scripts/notification-worker.ts` emits structured Pino logs and exposes queue state via `GET /api/admin/outbox`, but has no standalone healthcheck file/socket.
- **Recommended Fix:** Touch a `/tmp/worker-heartbeat` timestamp on each poll loop and check its mtime in Docker `HEALTHCHECK` (`find /tmp/worker-heartbeat -mmin -1`).

---

## 3. Non-Destructive Checks Executed During This Audit

- `NODE_ENV=production npx tsx -e "import { env } from './src/lib/env'"` (missing `DATABASE_URL`): **Failed fast as expected** (`Missing required environment variable: DATABASE_URL`).
- `NODE_ENV=production DATABASE_URL="postgresql://dummy" AUTH_SECRET="short" npx tsx -e "import { env } from './src/lib/env'"`: **Failed fast as expected** (`AUTH_SECRET must be at least 32 characters in production.`).
- Confirmed `GET /api/health` checks live PostgreSQL (`SELECT 1`) and returns `503` on disconnection.
- Confirmed `git log -n 1` at `252df1a` with clean working tree and passing GitHub Actions CI run `51651535811`.

---

## 4. Prioritized Implementation Roadmap

1. **Immediate (Before Any Public Launch):**
   - **P1-01:** Add auth + owner/admin RBAC to `GET /api/uploads/[...path]` for `verifications` and `Cache-Control: private, no-store`.
   - **P2-01:** Add persistent `uploads_data:/app/storage` volume to `docker-compose.yml`.
   - **P2-03:** Parameterize `POSTGRES_USER`/`POSTGRES_PASSWORD` in `docker-compose.yml` and remove public port `5433` in production.
2. **Pre-Cutover Hardening:**
   - **P2-02:** Hash `resetToken` with SHA-256 and rate-limit `PUT /api/auth/forgot-password`.
   - **P2-04 & P3-03:** Add Docker `HEALTHCHECK` to `app` and `worker`.
   - **P2-05:** Add cross-platform `backup-db.sh` / `restore-db.sh` with confirmation guard.
   - **P3-01:** Configure and verify live Stripe/Razorpay test webhooks and SMTP delivery.
3. **Scale-Out (Only When Moving Beyond Single-Instance):**
   - **P1-02:** Move `src/lib/rate-limit.ts` to Redis (`RATE_LIMIT_DRIVER=redis`) and enforce trusted reverse-proxy `X-Forwarded-For` handling.
