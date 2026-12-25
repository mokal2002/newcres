# Crescent Production & Staging Environment Checklist

**Date:** 2026-12-26

## Required Infrastructure & Secrets
- [ ] **PostgreSQL 16** running on private network (`crescent_internal`), no public DB port exposed.
- [ ] **`POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB`** set to unique strong values.
- [ ] **`AUTH_SECRET`** generated with `openssl rand -base64 48` (>= 32 chars, unique per environment).
- [ ] **`NEXT_PUBLIC_APP_URL`** set to exact `https://` origin.
- [ ] **HTTPS / TLS** active at reverse proxy (required for `Secure` session cookies in `NODE_ENV=production`).
- [ ] **`TRUST_PROXY_HEADERS=true`** set when behind a trusted reverse proxy.
- [ ] **Persistent Volumes** mounted for PostgreSQL (`postgres_data`) and uploads (`uploads_data:/app/storage`).
- [ ] **Single-Instance Rate Limit Note:** In-memory rate limiter (`MAX_ENTRIES = 10_000`) is active; configure Redis before scaling to multiple `app` replicas.

## Payment, Email & SMS Activation (Owner Approval Required)
- [ ] **Razorpay (`PAYMENT_GATEWAY=razorpay`):** `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `DEFAULT_CURRENCY=INR`.
- [ ] **SMTP Email:** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` + SPF/DKIM/DMARC verified.
- [ ] **SMS / OTP:** Not implemented (`Twilio`/`MSG91` integration deferred); email+password auth active.

## Operational Readiness
- [ ] `npx prisma migrate deploy` applied cleanly (8 migrations).
- [ ] Initial `SUPER_ADMIN` created via `node scripts/bootstrap-super-admin.mjs`.
- [ ] `qa-seed.mjs` and `QA_SEED_PASSWORD` **not** used in staging/production.
- [ ] Automated daily `scripts/backup-db.sh` scheduled and restore drill verified.
- [ ] `/api/health` and worker heartbeat (`/tmp/crescent-worker-heartbeat`) monitored.
