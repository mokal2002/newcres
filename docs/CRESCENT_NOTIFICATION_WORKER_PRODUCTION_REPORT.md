# Crescent — Phase B2.1: Notification Worker Production Readiness Report

**Date:** 2026-12-24
**Scope:** Standalone compiled production runtime for the `NotificationOutbox` worker (`dist-worker/`), Docker & Docker Compose `worker` service, production container verification, documentation synchronization, and full regression verification.

---

## 1. Production Worker Runtime Architecture

- **Compilation (`tsconfig.worker.json` & `npm run worker:build`):**
  Compiles `scripts/notification-worker.ts`, `src/lib/notifications-outbox.ts`, and `src/lib/prisma.ts` into CommonJS JavaScript under `dist-worker/`.
- **Zero DevDependency Runtime (`npm run worker:start`):**
  Executes `node dist-worker/scripts/notification-worker.js` using pure Node.js 22 and `@prisma/client` (already bundled in `.next/standalone/node_modules`), without requiring `tsx` or `devDependencies` in production.
- **Docker & Compose (`Dockerfile` & `docker-compose.yml`):**
  - `Dockerfile` runs `npm run worker:build` in the `builder` stage and copies `/app/dist-worker` into the `runner` stage.
  - `docker-compose.yml` defines a dedicated `worker` service (`container_name: truelysell-worker`, `restart: unless-stopped`, `command: ["node", "dist-worker/scripts/notification-worker.js"]`) running independently from the `app` web service (`node server.js`).
- **Structured Logging & Signals:**
  `scripts/notification-worker.ts` emits structured JSON log lines (`worker_started`, `batch_processed`, `batch_error`, `shutdown_signal`, `worker_stopped`, `fatal_error`), traps `SIGINT`/`SIGTERM`, finishes any active batch, disconnects Prisma cleanly, and recovers abandoned `PROCESSING` leases via `recoverAbandonedOutboxEvents()`.

---

## 2. Production Docker Container Verification

Verified against the production image `crescent-prod-test:b21` (`Dockerfile`) connected to a disposable PostgreSQL 16 database (`truelysell_docker_b21`, migrated via `npx prisma migrate deploy` and seeded via `node scripts/qa-seed.mjs`):

| Test Step | Verification | Result |
|---|---|---|
| 1. Production Image Build | `docker build -t crescent-prod-test:b21 .` (`next build` + `worker:build`) | **PASS** |
| 2. Production Web Container | `crescent-web-test` (`node server.js`, `NODE_ENV=production`) `/api/health` | **PASS** (`200 {"status":"ok","database":"connected"}`) |
| 3. Production Worker Container | `crescent-worker-test` (`node dist-worker/scripts/notification-worker.js`) startup log | **PASS** (`worker_started`, `nodeEnv: "production"`) |
| 4–6. Outbox Event Processing | Created `docker-test-1` (`PENDING`) -> processed to `SENT`, `Notification` count = 1 | **PASS** (`batch_processed` `claimed:1, sent:1`) |
| 7–8. Worker Restart Idempotency | `docker restart crescent-worker-test` -> `Notification` count for `docker-test-1` remained `1` | **PASS** (0 duplicates) |
| 9. Graceful Shutdown | `docker stop crescent-worker-test` -> logged `shutdown_signal` (`SIGTERM`) & `worker_stopped` | **PASS** |
| 10. Web Availability During Worker Outage | `GET /api/health` -> `200`, `GET /api/services` -> `200` while worker stopped | **PASS** |
| 11. Queued Event Catch-Up on Restart | Created `docker-test-2` while worker stopped -> `docker start crescent-worker-test` -> `SENT`, `Notification` count = 1 | **PASS** |
| 12. Cleanup | Removed test containers and dropped `truelysell_docker_b21` (local `truelysell` untouched) | **PASS** |

---

## 3. Documentation Synchronized

- `README.md`: Added `npm run worker:notifications` (local dev) and `docker compose up -d --build` (`app` + `worker`) notes.
- `DEPLOYMENT.md`: Updated Docker deployment and rollback commands to manage both `app` and `worker` services.
- `docs/CRESCENT_CI_CD_GUIDE.md`: Updated Section 6 to document `tsconfig.worker.json`, `npm run worker:build`, `npm run worker:start`, structured JSON logs, and the `worker` Compose service.
- `docs/CRESCENT_NOTIFICATION_OUTBOX_ARCHITECTURE.md`: Documented local vs production worker commands.
- `.env.example`: Added `OUTBOX_POLL_INTERVAL_MS="5000"` and `OUTBOX_BATCH_SIZE="25"`.

---

## 4. Regression Verification Results

| Check | Command | Result |
|---|---|---|
| Prisma Client | `npx prisma generate` | **PASS** |
| TypeScript | `npx tsc --noEmit` | **PASS** (0 errors) |
| ESLint | `npm run lint` | **PASS** (0 errors, 16 warnings) |
| Production Build | `npm run build` | **PASS** (59 routes) |
| Worker Build | `npm run worker:build` | **PASS** |
| Notification Outbox QA | `npx tsx scripts/qa-notification-outbox.ts` | **6 / 6 PASS** |
| Industry Audit QA | `npx tsx scripts/qa-industry-audit.ts` | **10 / 10 PASS** |
| Provider Operations QA | `npx tsx scripts/qa-provider-operations.ts` | **5 / 5 PASS** |
| Multi-Provider Isolation QA | `npx tsx scripts/qa-multi-provider-isolation.ts` | **6 / 6 PASS** |
| Admin & Super Admin QA | `npx tsx scripts/qa-admin-superadmin.ts` | **8 / 8 PASS** |
| Marketplace Workflows QA | `npx tsx scripts/qa-marketplace-workflows.ts` | **8 / 8 PASS** |
| Full QA Suite | `node scripts/qa-full-suite.mjs` | **23 / 23 PASS** |
| Playwright Browser E2E | `npx playwright test` | **16 / 16 PASS** (2.5m) |

---

## 5. Remaining Limitations

- Live SMTP email and Twilio SMS channels remain deferred (configuration-gated) and are not enabled in this phase.
