# Crescent — CI/CD & Notification Worker Operations Guide

## 1. CI Workflow Overview

The GitHub Actions workflow is defined in [.github/workflows/ci.yml](../../.github/workflows/ci.yml) (`Crescent CI`).

### Triggers & Controls
- **Triggers:** `push` to `main`, `pull_request` targeting `main`, and manual `workflow_dispatch`.
- **Permissions:** Least-privilege (`contents: read`).
- **Concurrency:** Grouped by `${{ github.workflow }}-${{ github.ref }}` with `cancel-in-progress: true` to cancel superseded runs on rapid pushes.
- **Runtime:** `ubuntu-latest`, Node.js `22` (matching `Dockerfile` `node:22-alpine`) with npm dependency caching (`cache: npm` + `npm ci`).

### Isolated PostgreSQL 16 Service
- Uses `postgres:16-alpine` (matching `docker-compose.yml`) with a dedicated `crescent_ci` database and `pg_isready` health check.
- Applies committed migrations with `npx prisma migrate deploy` and generates Prisma Client with `npx prisma generate`.
- Seeds isolated `@crescent.local` QA accounts via `node scripts/qa-seed.mjs`.

### Automated Quality Gates
1. `npm ci`
2. `npx prisma migrate deploy && npx prisma generate`
3. `npx tsc --noEmit`
4. `npm run lint`
5. `npm run build`
6. `node scripts/qa-seed.mjs`
7. **Backend QA & Notification Outbox Suites** (run against `npm run dev` in `PAYMENT_GATEWAY=sandbox` mode, restarting the server between small batches to respect the 15-login/60s rate limit on `POST /api/auth/login` without weakening production rate limits):
   - `scripts/qa-notification-outbox.ts`
   - `scripts/notification-worker.ts --once`
   - `scripts/qa-phase-a.ts`
   - `scripts/qa-industry-audit.ts`
   - `scripts/qa-provider-operations.ts`
   - `scripts/qa-multi-provider-isolation.ts`
   - `scripts/qa-scheduling-ui.ts`
   - `scripts/qa-admin-superadmin.ts`
   - `scripts/qa-marketplace-workflows.ts`
   - `scripts/qa-product-features.ts`
   - `scripts/qa-payment-audit-tests.ts`
   - `scripts/qa-payment-gateway-tests.mjs`
   - `scripts/qa-full-suite.mjs`
8. **Playwright Browser Tests** (`npx playwright test` using Chromium)

---

## 2. Required Environment Variables

All CI environment variables use non-production, sandbox-only defaults:

| Variable | CI Value / Source | Purpose |
|---|---|---|
| `DATABASE_URL` | `postgresql://crescent_ci:crescent_ci_password@localhost:5432/crescent_ci?schema=public` | Isolated PostgreSQL 16 service container |
| `AUTH_SECRET` | Ephemeral CI-only 32+ char string | JWT session signing in CI |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Base URL for server & tests |
| `PAYMENT_GATEWAY` | `sandbox` | Sandbox-only payment mode (never live Stripe/Razorpay) |
| `DEFAULT_CURRENCY` | `INR` | Default marketplace currency |
| `MEDIA_STORAGE_DRIVER` | `local` | Local upload storage under `./storage/uploads/` |
| `UPLOAD_MAX_SIZE_MB` | `5` | Max upload size |
| `EMAIL_FROM` | `Crescent CI <noreply@crescent.local>` | Console-only email sender |
| `QA_SEED_PASSWORD` | `${{ secrets.QA_SEED_PASSWORD }}` (or CI fallback) | Password for `@crescent.local` QA seed accounts |

Never commit `.env`, never print secrets in workflow logs, and never configure live Stripe, Razorpay, SMTP, or Twilio credentials in CI.

---

## 3. QA Database Safety

- CI runs exclusively against the ephemeral `postgres:16-alpine` service container (`crescent_ci`) created for that job.
- CI never connects to your local `truelysell` database (port `5433`) or any external/production database.
- `prisma db push` and `prisma migrate reset` are never executed in CI.

---

## 4. Reproducing CI Locally

To reproduce CI checks locally without affecting your main `truelysell` database:

1. Create a disposable database in your local PostgreSQL container (or a separate Postgres container) and point `DATABASE_URL` to that disposable database.
2. Run migrations and build checks:
   ```bash
   npm ci
   npx prisma migrate deploy
   npx prisma generate
   npx tsc --noEmit
   npm run lint
   npm run build
   ```
3. Seed the disposable database (`QA_SEED_PASSWORD` set in `.env` or shell):
   ```bash
   node scripts/qa-seed.mjs
   ```
4. Start the server in dev/sandbox mode (`npm run dev`) and run the QA scripts and `npx playwright test` (spacing batches by ~60s or restarting the dev server between batches to stay within the 15-login/60s rate limit).

---

## 5. Investigating Failed Runs, Artifacts & Reruns

- **Job Summary:** Open the workflow run in GitHub Actions -> **Summary** to view the per-step outcome table (`deps`, `prisma`, `tsc`, `lint`, `build`, `seed`, `backend_qa`, `playwright`).
- **Step Logs:** Expand the failing step in the job log to inspect exact assertions, TypeScript/ESLint errors, or HTTP status codes.
- **Playwright Failure Artifacts:** On any job failure, the `Upload Playwright artifacts on failure` step uploads `playwright-failure-artifacts` (containing `playwright-report/` and `test-results/` screenshots and traces, retained for 14 days). Download it from the **Artifacts** section on the workflow run summary page.
- **Rerunning:** Use **Re-run all jobs** or **Re-run failed jobs** in the top-right corner of the GitHub Actions run page.

---

## 6. Notification Worker Operations

### Current Runtime Architecture
- **Local Development:** `npm run worker:notifications` (`tsx scripts/notification-worker.ts`).
- **Production Build & Runtime:** `npm run worker:build` compiles `scripts/notification-worker.ts`, `src/lib/notifications-outbox.ts`, and `src/lib/prisma.ts` via `tsconfig.worker.json` into `dist-worker/` CommonJS JavaScript.
- **Production Docker Image:** `Dockerfile` runs `npm run worker:build` in the `builder` stage and copies `/app/dist-worker` into the `runner` stage alongside `.next/standalone` (which already contains `@prisma/client` and `.prisma/client`).
- `docker-compose.yml` runs the `worker` service (`node dist-worker/scripts/notification-worker.js`) independently of the `app` web service (`node server.js`), with `restart: unless-stopped` and zero `tsx`/devDependency requirements in production.

### Local & Production Startup
- **Local daemon:** `npm run worker:notifications` (polls every `OUTBOX_POLL_INTERVAL_MS`, default `5000` ms, batch size `OUTBOX_BATCH_SIZE`, default `25`).
- **Bounded / one-shot execution (CI & cron):** `npx tsx scripts/notification-worker.ts --once` (or `node dist-worker/scripts/notification-worker.js --once`).
- **Production daemon:** `npm run worker:start` (`NODE_ENV=production node dist-worker/scripts/notification-worker.js`).

### Graceful Shutdown & Restart Recovery
- `scripts/notification-worker.ts` traps `SIGINT` and `SIGTERM`, emits structured JSON logs (`worker_started`, `batch_processed`, `batch_error`, `shutdown_signal`, `worker_stopped`), finishes the active `processOutboxBatch()` call, disconnects Prisma (`prisma.$disconnect()`), and exits cleanly.
- On startup or next batch, `recoverAbandonedOutboxEvents()` inside `processOutboxBatch()` automatically resets any stale `PROCESSING` rows whose lease has expired back to `RETRY` so crashed workers never strand notifications.

### Health Monitoring & Outage Behavior
- **Monitoring:** Super Admin / Admin can inspect queue counts (`PENDING`, `PROCESSING`, `RETRY`, `DEAD`, `SENT`) via `GET /api/admin/outbox` and trigger manual retries or immediate batch processing via `POST /api/admin/outbox`.
- **When the worker is unavailable:** Because `enqueueOutboxEvents` runs inside the same `prisma.$transaction` as bookings, payments, refunds, payouts, and messages, events are never lost. Request handlers also call `dispatchOutboxBestEffort()`, and any remaining `PENDING`/`RETRY` events are processed automatically as soon as the worker restarts.
