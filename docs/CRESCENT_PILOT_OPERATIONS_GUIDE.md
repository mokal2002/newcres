# Crescent Pilot Operations & Deployment Guide (Hosting-Agnostic)

**Phase:** D — Real-World Pilot Preparation  
**Date:** 2026-12-26

---

## 1. Hosting-Agnostic Production Deployment Architecture

Crescent's production package ([Dockerfile](file:///c:/Users/Swapnil%20Mokal/Pictures/ConvertPHPSite/truelysell-modern/Dockerfile), [docker-compose.yml](file:///c:/Users/Swapnil%20Mokal/Pictures/ConvertPHPSite/truelysell-modern/docker-compose.yml)) runs 3 independent services on an isolated internal network (`crescent_internal`):

1. **PostgreSQL 16 (`postgres`):** Persistent `postgres_data` volume, `pg_isready` health check, no public host port exposed in production (`5433:5432` is isolated to `docker-compose.dev.yml`).
2. **Next.js Web App (`app`):** Standalone Next.js production server on port `3000`, persistent `uploads_data:/app/storage` volume, `/api/health` health check.
3. **Notification Outbox Worker (`worker`):** Compiled `node dist-worker/scripts/notification-worker.js` (`npm run worker:build` / `npm run worker:start`) polling `NotificationOutbox` with `SKIP LOCKED`, graceful `SIGTERM`/`SIGINT` shutdown, abandoned `PROCESSING` recovery, and `/tmp/crescent-worker-heartbeat` health check.

### Multi-Instance & Rate-Limiter Constraint
- The current rate limiter (`src/lib/rate-limit.ts`) uses a bounded in-memory `Map` (`MAX_ENTRIES = 10_000`) per Node.js process.
- **Pilot Guidance:** Suitable for single-instance pilot deployment behind an HTTPS reverse proxy (set `TRUST_PROXY_HEADERS=true` when behind a trusted proxy). Before scaling horizontally to multiple web instances, migrate the rate limiter to Redis.

---

## 2. Database Migrations, Backup & Restore Procedures

- **Migrations:** Always apply committed migrations via `npx prisma migrate deploy` (never `prisma db push` or `prisma migrate reset`).
- **Backups:** Use `scripts/backup-db.sh` (Linux/CI) or `scripts/backup-db.ps1` (Windows). Requires explicit target database and writes validated `pg_dump` archives.
- **Restore:** Use `scripts/restore-db.sh --confirm-restore` or `scripts/restore-db.ps1 -ConfirmRestore`. Enforces production-name guard and non-empty backup validation.
- **Rollback / Incident Recovery:** Stop `app` and `worker`, restore the latest verified `pg_dump` to a clean database or revert to the previous container image tag, verify `/api/health`, then restart `worker` and `app`.

---

## 3. Pilot Operations Playbook

| Scenario | Operational Procedure |
|---|---|
| **Provider Onboarding** | Provider registers -> completes profile & PINs -> uploads KYC PDF -> Admin reviews in `/admin/verifications` (`Approve` / `Request Resubmission` / `Reject`). |
| **Failed Payment** | Booking remains `PAY_TO_CONFIRM` / `UNPAID`; customer can retry checkout from `Dashboard → Bookings → Pay`. |
| **Booking Dispute / Refund** | Customer submits refund request (`POST /api/refunds/request`) -> Admin inspects booking & history in `/admin/refunds` -> approves (`PROCESSED`) or rejects. |
| **Staff Absence / Rejection** | Staff rejects or goes on leave -> Provider receives notification and reassigns another eligible staff member or uses `Offer to My Staff`. |
| **Provider Rejection / Suspension** | Admin sets verification `REJECTED` or suspends account in `/admin/users` (revokes active sessions). |

---

## 4. Go / No-Go Checklist Before Opening Real Customer Registration

- [ ] **Owner:** Approve draft Customer & Provider policies (`docs/CRESCENT_BUSINESS_POLICIES_DRAFT.md`) and platform commission rate.
- [ ] **Owner:** Configure live Razorpay merchant keys (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`) and verify 1 live ₹1–₹10 end-to-end test + refund.
- [ ] **Owner:** Configure production SMTP credentials (`SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`) and verify password-reset email delivery.
- [ ] **Infra:** Provision single-instance HTTPS reverse proxy, `AUTH_SECRET` (>= 32 chars), persistent volumes (`postgres_data`, `uploads_data`), and automated daily `backup-db.sh` cron.
- [ ] **Ops:** Bootstrap initial `SUPER_ADMIN` via `scripts/bootstrap-super-admin.mjs` and onboard initial verified pilot providers before opening customer signups.
