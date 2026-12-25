# Crescent Staging Deployment Guide (Hosting-Agnostic)

**Repository:** `https://github.com/mokal2002/newcres`  
**Date:** 2026-12-26  
**Scope:** Reproducible Docker-based staging deployment without vendor lock-in.

---

## 1. Architecture Overview

`docker-compose.yml` orchestrates three services on an isolated bridge network (`crescent_internal`):
1. `postgres` (`postgres:16-alpine`) — persistent `postgres_data` volume, `pg_isready` health check, no public host port exposed.
2. `app` (Next.js standalone `node server.js`, port `3000`) — persistent `uploads_data:/app/storage` volume, `/api/health` health check.
3. `worker` (`node dist-worker/scripts/notification-worker.js`) — independent Notification Outbox processor with `/tmp/crescent-worker-heartbeat` health check.

---

## 2. Environment Separation

| Environment | `DATABASE_URL` | `AUTH_SECRET` | `PAYMENT_GATEWAY` | Upload Storage |
|---|---|---|---|---|
| **Local Dev** | `localhost:5433/truelysell` (`docker-compose.dev.yml`) | Dev fallback or `.env` | `sandbox` | `./storage/uploads` |
| **GitHub Actions CI** | Ephemeral PostgreSQL 16 container (`crescent_ci`) | CI job secret | `sandbox` | Runner local |
| **Staging** | Dedicated staging DB (`postgres:5432/...`) | Unique 32+ char secret (`openssl rand -base64 48`) | `razorpay` (test keys) or `stripe` (test keys) | Dedicated `uploads_data` volume |
| **Production** | Dedicated production DB | Unique 32+ char secret | `razorpay` / `stripe` (live keys) | Dedicated `uploads_data` volume |

> [!IMPORTANT]
> Never reuse local `.env` secrets, QA passwords (`QA_SEED_PASSWORD`), or the local database in staging or production. `SandboxGateway` is automatically blocked (`503`) whenever `NODE_ENV=production`.

---

## 3. Step-by-Step Staging Deployment

1. **Prepare `.env` on the staging host** (based on `.env.example`):
   - Set `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, and `AUTH_SECRET` (32+ chars).
   - Set `NEXT_PUBLIC_APP_URL=https://staging.yourdomain.com`.
   - Set `TRUST_PROXY_HEADERS=true` when running behind Nginx / Caddy / Traefik / Cloud Load Balancer.
   - Configure `PAYMENT_GATEWAY=razorpay` (with Razorpay test keys) or leave unconfigured until ready.
2. **Start PostgreSQL & Apply Migrations:**
   ```bash
   docker compose up -d postgres
   docker compose run --rm app npx prisma migrate deploy
   ```
   *(Never use `prisma db push` or `prisma migrate reset`.)*
3. **Start Web App & Notification Worker:**
   ```bash
   docker compose up -d --build app worker
   ```
4. **Verify Health:**
   - `curl -sf https://staging.yourdomain.com/api/health` -> `{"status":"ok","database":"connected"}`
   - `docker compose ps` -> `postgres`, `app`, and `worker` all report `(healthy)`.

---

## 4. Domain, DNS, HTTPS & Reverse Proxy Requirements

- **DNS:** Point `A`/`AAAA` (or `CNAME`) for `staging.yourdomain.com` to the reverse proxy host.
- **HTTPS Mandatory:** `src/lib/auth.ts` sets `secure: process.env.NODE_ENV === "production"` on `truelysell_session`. All non-`localhost` staging/production traffic **must** be served over HTTPS so browsers send session cookies.
- **Reverse Proxy Headers:** Forward `Host`, `X-Forwarded-Proto: https`, `X-Forwarded-For`, and `X-Real-IP` to `127.0.0.1:3000`, and set `TRUST_PROXY_HEADERS=true`.
- **Upload URLs:** Files are served from `/api/uploads/...` backed by `uploads_data:/app/storage`; private `verifications` files enforce authentication and `Cache-Control: private, no-store`.

---

## 5. Backup, Restore, Rollback & Worker Recovery

- **Daily Backups:** Run `scripts/backup-db.sh <target_db>` via cron and store encrypted dumps off-host.
- **Restore:** Stop `app` and `worker`, run `scripts/restore-db.sh <backup_file> <target_db> --confirm-restore`, verify row counts, then start `worker` and `app`.
- **Rollback:** Re-deploy the previous container image tag (`docker compose up -d app worker`) and restore the pre-migration backup if schema changes occurred.
- **Worker Recovery:** If `worker` stops or restarts, `app` continues serving traffic and writing to `NotificationOutbox`. On restart, `worker` automatically recovers abandoned `PROCESSING` rows and drains pending `PENDING` events.
