# Crescent — Production Deployment & Operations Guide

## 1. Production Architecture

Production runs a five-container Docker Compose stack ([docker-compose.yml](docker-compose.yml)) on an isolated `crescent_internal` bridge network:

| Service | Image / Dockerfile | Role | Ports & Exposure |
|---|---|---|---|
| `postgres` | `postgres:16-alpine` | Primary PostgreSQL 16 database (`crescent_postgres_data` volume) | Internal `5432` only (no host port) |
| `app` | `Dockerfile` (`nextjs` UID 1001) | Next.js frontend SSR + `/api/health` + `/api/admin/system/revalidate` | Internal `3000` only (`expose`) |
| `api` | `Dockerfile.api` (`crescentapi` UID 1001) | NestJS REST API (`/api/v1/*`, Swagger disabled in production) | Internal `4000` only (`expose`) |
| `worker` | `Dockerfile` (`dist-worker/scripts/notification-worker.js`) | Background `NotificationOutbox` & email delivery worker | No listening ports |
| `proxy` | `nginx:1.27-alpine` ([docker/nginx.prod.conf](docker/nginx.prod.conf)) | TLS termination, HTTP->HTTPS redirect, `/api/*` routing | Host `80` (`PROXY_HTTP_PORT`) and `443` (`PROXY_HTTPS_PORT`) |

### Persistent Storage
- `crescent_postgres_data`: PostgreSQL data directory (`/var/lib/postgresql/data`).
- `crescent_uploads`: Shared upload volume mounted at `/app/storage` in `app`, `api` (`UPLOAD_DIR=/app/storage/uploads`), and `worker`. Both `nextjs` (`Dockerfile`) and `crescentapi` (`Dockerfile.api`) run with UID `1001` / GID `1001`.

### Local vs. Staging vs. Production Separation
- **Local Development**: `docker-compose.dev.yml` (Postgres on `127.0.0.1:5433`), `NODE_ENV=development`, `TRUST_PROXY_HEADERS=false`, `.env`.
- **Staging**: `docker-compose.staging.yml` + `.env.staging` + `docker/nginx.staging.conf` (HTTP on `localhost:3001`, dedicated `postgres_staging_data` & `staging_uploads` volumes).
- **Production**: `docker-compose.yml` + production `.env` + `docker/nginx.prod.conf` (HTTPS on `443`, HTTP->HTTPS redirect on `80`, dedicated `crescent_postgres_data` & `crescent_uploads` volumes). Never reuse staging or development credentials in production.

---

## 2. Environment Variable Reference

Copy `.env.example` to `.env` on the target host and populate:

- **Database**: `POSTGRES_USER`, `CRESCENT_DB_PASSWORD`, `POSTGRES_DB`, `DATABASE_URL`
- **Auth & Proxy (Fail-closed in `NODE_ENV=production`)**:
  - `AUTH_SECRET`: 32+ random characters (`openssl rand -base64 48`).
  - `TOTP_ENCRYPTION_KEY`: **Required** separate 32+ random characters for AES-256-GCM TOTP secret encryption (must never reuse `AUTH_SECRET`).
  - `TOTP_ENFORCEMENT_MODE`: `"required"` (default in production Compose) or `"optional"`.
  - `TRUST_PROXY_HEADERS`: **Must be `"true"`** (required by both `docker-compose.yml` and startup validation in `src/instrumentation.ts` and `apps/api/src/config/env.ts`).
  - `CORS_ORIGIN`: **Required** exact origin allowlist (e.g. `https://your-domain.example`), no wildcard `*` or trailing slash.
  - `NEXT_PUBLIC_APP_URL`: Public HTTPS URL (e.g. `https://your-domain.example`).
- **TLS / Proxy**: `TLS_CERT_DIR` (host directory containing `fullchain.pem` and `privkey.pem`), `PROXY_HTTP_PORT` (`80`), `PROXY_HTTPS_PORT` (`443`).
- **Payments**: `PAYMENT_GATEWAY` (`stripe` or `razorpay`; `sandbox` is blocked in production), `DEFAULT_CURRENCY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`.
- **Email & Worker**: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `OUTBOX_POLL_INTERVAL_MS`, `OUTBOX_BATCH_SIZE`.
- **Uploads**: `MEDIA_STORAGE_DRIVER=local`, `UPLOAD_DIR=/app/storage/uploads`, `UPLOAD_MAX_SIZE_MB=5`.

---

## 3. TLS Certificate Provisioning

`docker/nginx.prod.conf` expects externally mounted TLS files inside the `proxy` container:
- `/etc/nginx/certs/fullchain.pem`
- `/etc/nginx/certs/privkey.pem`

Mount your certificate directory via `TLS_CERT_DIR` (default `./docker/certs`). Never commit real private keys or certificates to Git (`docker/certs/` must remain untracked/gitignored).

- Port `80` serves `/.well-known/acme-challenge/` and redirects all other traffic (`301`) to `https://$host$request_uri`.
- Port `443` terminates TLS 1.2/1.3, enables HSTS (`Strict-Transport-Security`), overwrites `X-Real-IP` and `X-Forwarded-For` with `$remote_addr`, and forwards `X-Forwarded-Proto https`.
- **If Cloudflare or another CDN sits in front of Nginx:** configure `ngx_http_realip_module` (`set_real_ip_from <CIDR>;` + `real_ip_header CF-Connecting-IP;`) and restrict origin ports `80`/`443` to CDN IPs.

---

## 4. Safe Production Migration & Deployment Sequence

Production deployments **must** use committed Prisma migrations (`prisma/migrations/`) via `prisma migrate deploy` — never `prisma migrate reset`, `prisma db push`, or `docker compose down -v`.

1. **Validate environment & Compose configuration:**
   ```bash
   docker compose config --quiet
   ```
2. **Back up PostgreSQL before any migration:**
   ```bash
   ./scripts/backup-db.sh
   ```
3. **Start PostgreSQL and wait for health:**
   ```bash
   docker compose up -d postgres
   ```
4. **Run Prisma migrations once explicitly:**
   ```bash
   npx prisma migrate deploy
   ```
   *(For a pre-migration database matching `0000_init`, baseline once with `npx prisma migrate resolve --applied 0000_init` first.)*
5. **Bootstrap Super Admin (initial setup only):**
   ```bash
   node scripts/bootstrap-super-admin.mjs superadmin@example.com "<StrongPassword>"
   ```
6. **Build and start upstream services (`api`, `app`, `worker`):**
   ```bash
   docker compose up -d --build api app worker
   ```
7. **Start the Nginx reverse proxy once upstreams are healthy:**
   ```bash
   docker compose up -d proxy
   ```
8. **Verify health and critical endpoints:**
   - `docker compose ps` (all 5 containers healthy)
   - `https://<your-domain>/api/health` (`200`, Next.js)
   - `https://<your-domain>/api/v1/health` (via internal `api` container healthcheck) and `https://<your-domain>/api/auth/me` (`401 { "user": null }`, NestJS)
9. **Record the deployed Git commit and migration status:**
   ```bash
   git rev-parse HEAD
   npx prisma migrate status
   ```

---

## 5. Backup, Restore & Rollback

- **Database backup:** `./scripts/backup-db.sh` (or `.\scripts\backup-db.ps1` on Windows).
- **Database restore (explicit target + confirmation required):** `./scripts/restore-db.sh --file backups/crescent-YYYYMMDD-HHMMSS.sql --target-db <db> --db-user <user>`.
- **Application rollback (separate from DB rollback):**
  1. Check out the previous known-good commit: `git checkout <previous-commit>`
  2. Rebuild and restart `api`, `app`, and `worker`: `docker compose up -d --build api app worker`
  3. **Do NOT blindly restore an older database dump over newer production data** unless a schema/data incident explicitly requires point-in-time recovery and data loss is approved.

---

## 6. CI Workflow & Required Checks

GitHub Actions (`.github/workflows/ci.yml`) runs on every pull request and push to `main`:
- `npm ci`, `npx prisma migrate deploy`, `npx prisma generate`
- `npm run api:typecheck`, `npm run api:build`, `npm run worker:build`
- `npx tsc --noEmit`, `npm run lint`, `npm run build`
- Complete `@crescent/api` Jest suite (`npm --workspace=@crescent/api test -- --runInBand --testTimeout=15000`) against an isolated PostgreSQL `crescent_ci_api_test` database
- Seeded backend QA batches (`qa-session-security`, `qa-production-security`, `qa-login-rate-limit` unit/dev/prod, `qa-notification-outbox`, `notification-worker --once`, `qa-phase-a`, `qa-industry-audit`, `qa-provider-operations`, `qa-multi-provider-isolation`, `qa-scheduling-ui`, `qa-admin-superadmin`, `qa-admin-scalability`, `qa-marketplace-workflows`, `qa-customer-experience`, `qa-business-entitlements`, `qa-product-features`, `qa-payment-audit-tests`, `qa-payment-gateway-tests`, `qa-full-suite`) and Playwright (`npx playwright test`).

## 7. Troubleshooting

- **`api` or `app` fails to start in production:** Verify `AUTH_SECRET` (>= 32 chars), `TRUST_PROXY_HEADERS=true`, and exact `CORS_ORIGIN` (with `https://` scheme, no trailing slash).
- **`proxy` fails to start:** Ensure `TLS_CERT_DIR` contains `fullchain.pem` and `privkey.pem`, then run `docker compose exec proxy nginx -t`.
- **Upload permission errors:** Confirm `crescent_uploads` is mounted at `/app/storage` and owned by UID/GID `1001`.
