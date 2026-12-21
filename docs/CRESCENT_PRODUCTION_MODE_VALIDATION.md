# Crescent — Production-Mode Validation & Acceptance Report

**Date**: 2026-12-21  
**Baseline Commit**: `177d99c`  
**Server Mode**: Next.js 16.5.3 Production Server (`npm run build` + `npm start` on `http://localhost:3000`)  
**Database**: PostgreSQL in Docker (`truelysell-postgres` on `localhost:5433`)

---

## 1. Production Build & Server Log Status
- `npm run build`: **PASS** (0 errors, 51/51 static/route checks compiled cleanly).
- `npm start` Server Log Observation: Ready in `1133ms`. Note: Next.js emits a startup notice: `⚠ "next start" does not work with "output: standalone" configuration. Use "node .next/standalone/server.js" instead.` — `next start` still served all routes on `http://localhost:3000` locally, and containerized/standalone deployments should invoke `node .next/standalone/server.js` as configured in `Dockerfile`.

---

## 2. Production E2E, Financial Integrity & Browser Results
- **Backend E2E Suite (`e2e-test.mjs`)**: **37 / 38 PASS**
  - The single expected non-pass (`POST /api/payments/checkout`) returned `503 Service Unavailable` (`"Live payment gateway is not configured."`) because `NODE_ENV=production` intentionally refuses to simulate sandbox payments when `STRIPE_SECRET_KEY` is unset.
- **Security, RBAC, IDOR & Concurrency Suite (`scripts/qa-full-suite.mjs`)**: **22 / 23 PASS**
  - Same expected `503` on sandbox checkout in `NODE_ENV=production` without `STRIPE_SECRET_KEY`.
  - **Financial & Concurrency Integrity Verified**:
    - Same-slot booking concurrency (`Promise.all`): `201, 409` (`pg_advisory_xact_lock`).
    - Refund double-credit concurrency (`Promise.all`): `200, 409` (atomic `updateMany` inside `$transaction`).
    - Negative wallet debit guard: `409 Conflict`.
    - Cross-provider service IDOR & cross-customer booking IDOR: `403 Forbidden`.
    - Non-admin access to `/api/admin/*`: `401` (unauthenticated/invalid JWT) and `403` (Customer/Provider/Staff).
- **Playwright Browser & Acceptance Suite (`npx playwright test`)**: **14 / 14 PASS** in `52.2s`
  - All 6 viewports (`1920x1080`, `1440x900`, `1024x768`, `768x1024`, `390x844`, `360x800`) passed with 0 console/page errors and 0 horizontal overflow.
  - Customer, Provider, Staff, Admin, `/admin` RBAC redirect, and Super Admin module navigation all passed.

---

## 3. Production-Mode Load Test vs `next dev` Comparison (`scripts/qa-stress-test.mjs`)
Targets: `/`, `/services`, `/api/services?q=Cleaning`, `/api/categories`, `/api/bookings` (auth), `/api/notifications` (auth), `/api/admin/overview` (auth).  
Host: 12 CPUs, 16,072 MB RAM (~6,128 MB free during prod run), runner RSS 90 MB.  
PostgreSQL connections observed on `truelysell`: 1 active, 22 idle.

| Stage | Prod (`npm start`) Reqs | Prod Errors | Prod p50 (ms) | Prod p95 (ms) | Prod p99 (ms) | Prod Throughput (req/s) | Dev (`next dev`) Throughput (req/s) | Speedup |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 10 VUs | 100 | 0 (0.00%) | 122 | 346 | 417 | **61.4** | 2.3 | **26.7x** |
| 25 VUs | 200 | 0 (0.00%) | 266 | 699 | 733 | **74.5** | 2.5 | **29.8x** |
| 50 VUs | 300 | 0 (0.00%) | 496 | 1330 | 1439 | **81.7** | 4.3 | **19.0x** |
| 100 VUs | 400 | 0 (0.00%) | 1079 | 2507 | 2754 | **78.3** | 3.3 | **23.7x** |

---

## 4. Backup & Recovery Verification
- Created full PostgreSQL dump (`pg_dump -U truelysell truelysell`, `105,221` bytes) into `truelysell-backup.sql`.
- Created isolated disposable database `truelysell_restore_test`, restored the dump via `psql`, and verified exact row-count parity without modifying `truelysell`:
  - Original (`truelysell`): `User=5 | Service=17 | Booking=3 | Category=10 | Payment=1 | Commission=1 | Payout=9 | AuditLog=1`
  - Restored (`truelysell_restore_test`): `User=5 | Service=17 | Booking=3 | Category=10 | Payment=1 | Commission=1 | Payout=9 | AuditLog=1`
- Dropped `truelysell_restore_test` cleanly after verification.

---

## 5. External Integration Readiness
| Integration | Status | Notes |
|---|---|---|
| PostgreSQL (`DATABASE_URL`) | **WORKING** | Verified locally on `localhost:5433` with Prisma & backup/restore. |
| Session Auth (`AUTH_SECRET`) | **WORKING** | 44-char secret configured; `httpOnly` JWT cookies verified across all 4 roles. |
| Local File Uploads (`/api/upload`) | **WORKING** | Local disk storage under `public/uploads/` active. |
| Stripe (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`) | **REQUIRES CREDENTIALS** | Unset in `.env`; production mode safely returns `503` instead of simulating live charges. |
| SMTP Email (`SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`) | **REQUIRES CREDENTIALS** | Unset in `.env`; email helpers fail-safe/no-op until SMTP credentials are provided. |
| Twilio SMS (`TWILIO_ACCOUNT_SID`) | **REQUIRES CREDENTIALS** | Unset in `.env`; templates & `/admin/plugins` toggle ready for credentials. |
| Google Drive (`GOOGLE_DRIVE_CLIENT_ID`) | **NOT CONFIGURED** | Unset in `.env`; not required for core marketplace operation. |
