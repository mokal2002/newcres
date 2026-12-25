# Crescent — Production Deployment & Operations Guide

## 1. Production Environment Variables
Copy `.env.example` to `.env` and configure:
- `POSTGRES_USER`, `CRESCENT_DB_PASSWORD`, `POSTGRES_DB` (required by `docker-compose.yml`)
- `DATABASE_URL`: PostgreSQL connection string (`postgresql://USER:PASSWORD@HOST:5432/DB?schema=public`)
- `AUTH_SECRET`: Cryptographically random 32+ character string (`openssl rand -base64 48`)
- `NEXT_PUBLIC_APP_URL`: Public HTTPS origin (e.g., `https://crescent.yourdomain.com`)
- `TRUST_PROXY_HEADERS`: Set `"true"` only behind a reverse proxy that strips/overwrites client `X-Forwarded-For` headers
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`

> **Note**: In `NODE_ENV=production`, `src/lib/env.ts` enforces `AUTH_SECRET` (>= 32 chars) and `src/app/api/payments/checkout/route.ts` blocks sandbox payments unless `STRIPE_SECRET_KEY` is configured.

## 2. Docker & Database Migrations
Production deployments **must** use committed Prisma migrations (`prisma/migrations/`) via `prisma migrate deploy` — never `prisma db push` or `prisma migrate reset`:
```bash
docker compose up -d postgres
npx prisma migrate deploy
npx prisma generate
node scripts/bootstrap-super-admin.mjs superadmin@yourdomain.com "<StrongPassword>"
docker compose up -d --build app worker
```
> Production runs two separate application containers from the same hardened image: `app` (`node server.js`) and `worker` (`node dist-worker/scripts/notification-worker.js`). The compiled worker runs in pure Node.js without `tsx` or development dependencies, and restarts automatically via `restart: unless-stopped`.
> If migrating an existing pre-migration database that already matches the `0000_init` schema, baseline it once with `npx prisma migrate resolve --applied 0000_init` before running `npx prisma migrate deploy`. See `docs/CRESCENT_DATABASE_MIGRATION_STRATEGY.md`.

## 3. SSL & Reverse Proxy (Nginx Example)
Terminate TLS 1.2/1.3 at Nginx or Cloudflare in front of `localhost:3000`:
```nginx
server {
    listen 443 ssl http2;
    server_name crescent.yourdomain.com;

    ssl_certificate /etc/letsencrypt/live/crescent.yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/crescent.yourdomain.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

## 4. Stripe Webhook Configuration
1. In the Stripe Dashboard → **Developers → Webhooks**, add endpoint:
   `https://crescent.yourdomain.com/api/payments/webhook`
2. Subscribe to events:
   - `checkout.session.completed`
   - `payment_intent.payment_failed`
   - `charge.refunded`
3. Copy the signing secret (`whsec_...`) into `STRIPE_WEBHOOK_SECRET`.

## 5. SMTP Setup
Configure `SMTP_HOST`, `SMTP_PORT` (`587` STARTTLS or `465` SSL), `SMTP_USER`, `SMTP_PASS`, and `EMAIL_FROM`. All transactional emails (welcome, password reset, booking confirmation/updates, payment confirmation, payouts, contact inquiries, and newsletter) use `src/lib/email.ts`.

## 6. Database Backup & Recovery
- **Create Backup:** `.\scripts\backup-db.ps1` (or `./scripts/backup-db.sh` on Linux/macOS)
- **Restore Backup (requires explicit target & confirmation):** `.\scripts\restore-db.ps1 -BackupFile backups\crescent-YYYYMMDD-HHMMSS.sql -TargetDb <db> -DbUser <user>` (or `./scripts/restore-db.sh --file ... --target-db <db> --db-user <user>`)
- See `docs/CRESCENT_BACKUP_RESTORE_SAFETY.md` and `docs/CRESCENT_DOCKER_STORAGE_AND_HEALTH.md` (including `uploads_data` volume backup).

## 7. Rollback Procedure
1. Stop the app and worker containers: `docker compose stop app worker`
2. Restore the last known-good DB backup via `restore-db.ps1`
3. Checkout the previous Git tag/commit (`git checkout <commit>`) and rebuild (`docker compose up -d --build app worker`).
