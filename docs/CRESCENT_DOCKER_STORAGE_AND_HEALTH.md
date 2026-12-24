# Crescent — Docker Persistent Storage, Hardening & Health Checks

## 1. Persistent Upload Storage (`P2-01`)

- `Dockerfile` creates `/app/storage/uploads` owned by `nextjs:nodejs` (`uid 1001`).
- `docker-compose.yml` mounts the named Docker volume `uploads_data:/app/storage` on the `app` service only (the `worker` service has no upload volume access).
- **Backup & Restore of Uploads:** Back up the `uploads_data` volume alongside PostgreSQL dumps:
  ```bash
  docker run --rm -v crescent_uploads_data:/data -v "$(pwd)/backups:/backup" alpine tar czf /backup/uploads-$(date +%Y%m%d).tar.gz -C /data .
  ```

## 2. Hardened Docker Compose Configuration (`P2-03`)

- `docker-compose.yml` removes hardcoded PostgreSQL credentials and requires explicit `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, and `AUTH_SECRET` environment variables (failing fast at `docker compose` interpolation if missing).
- PostgreSQL is attached only to the internal `crescent_internal` bridge network with no host port published in production.
- For local development tooling (e.g. running Prisma CLI from the host on port `5433`), use the dev override:
  ```bash
  docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres
  ```

## 3. Container Health Checks (`P2-04` & `P3-03`)

- **`postgres`:** `pg_isready -U ${POSTGRES_USER} -d ${POSTGRES_DB}` every `5s`.
- **`app`:** `fetch('http://127.0.0.1:3000/api/health')` every `15s` (`start_period: 15s`).
- **`worker`:** `scripts/notification-worker.ts` updates `WORKER_HEARTBEAT_FILE` (`/tmp/crescent-worker-heartbeat`) after each successful `processOutboxBatch()` poll; Docker `healthcheck` verifies the heartbeat file was updated within the last 60 seconds.
- Verified that stopping `worker` does not impact `app` (`/api/health` remains `200`).
