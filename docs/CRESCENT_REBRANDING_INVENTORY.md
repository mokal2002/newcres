# Crescent Rebranding Inventory (Legacy TruelySell Audit)

**Date:** 2026-12-26  
**Baseline Commit:** `14e7702`

| Location | Legacy Occurrence | Classification | Action |
|---|---|---|---|
| `src/lib/auth.ts` | `SESSION_COOKIE = "truelysell_session"` | Application identifier | Rename to `crescent_session` + update all QA scripts |
| `src/app/page.tsx` (4 lines) | `TruelySell-Inspired` / `TruelySell-Style` / `3-Step TruelySell` JSX comments | Customer-facing/code comment | Update comments to `Crescent` |
| `package.json`, `package-lock.json` | `"name": "truelysell-modern"` | Application identifier | Rename to `"crescent"` |
| `docker-compose.yml` | `truelysell-postgres`, `truelysell-app`, `truelysell-worker`, `postgres_data`, `uploads_data`, `POSTGRES_PASSWORD` | Docker identifier & credential | Rename to `crescent-postgres`, `crescent-app`, `crescent-worker`, `crescent_postgres_data`, `crescent_uploads`, `CRESCENT_DB_PASSWORD` |
| `.env.example` | `POSTGRES_USER="truelysell"`, `POSTGRES_DB="truelysell"` | Credential/configuration | Update to `crescent_app`, `crescent`, `CRESCENT_DB_PASSWORD` |
| `scripts/backup-db.ps1`, `backup-db.sh`, `restore-db.ps1`, `restore-db.sh` | Default `truelysell-postgres`, `truelysell` | Docker/DB identifier | Update defaults to `crescent-postgres`, `crescent_app`, `crescent` (keep `-Container` / `POSTGRES_CONTAINER` overrideable) |
| `scripts/qa-*.ts`, `scripts/qa-*.mjs` | `truelysell_session=` cookie assertions | Test-only identifier | Update to `crescent_session=` |
| `tests/crescent.spec.ts` (2 lines) | `customer@truelysell.local` in Razorpay mock | Test-only identifier | Update to `customer@crescent.local` |
| `prisma/seed.ts` (6 lines) | `@truelysell.local` demo seed emails | Test-only identifier | Update to `@crescent.local` |
| `prisma/migrate-wp.ts` (3 lines) | `../truelysell/demo-content/...` source path | Historical migration reference | Preserve (read-only path to original WP export) |
| `prisma/migrations/*` | Historical migration SQL | Historical migration reference | Preserve intact (never rewrite applied migrations) |
| `README.md`, `DEPLOYMENT.md` | `truelysell-YYYYMMDD-HHMMSS.sql`, local DB notes | Documentation | Update to `crescent` / `crescent_app` / `CRESCENT_DB_PASSWORD` |
| `docs/*` (earlier phase reports) | Historical references to `truelysell` in past test logs | Historical documentation | Preserve historical accuracy; document in rebranding report |
| Workspace folder `truelysell-modern/` | Directory name on disk | Historical folder path | Keep intact to avoid breaking Git history & local paths |
