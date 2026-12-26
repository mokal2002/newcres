# Crescent — Phase 1 Workspace & NestJS Foundation Guide

## Workspace Architecture (Temporary Phase 1 Layout)

During Phase 1, the existing Next.js application (`src/`), Prisma schema/migrations (`prisma/`), worker (`scripts/notification-worker.ts`), and Docker configs remain in place at the repository root so existing development, CI, and staging workflows continue operating unchanged.

`package.json` defines npm workspaces (`package-lock.json`):
- `apps/api` (`@crescent/api`): Independent NestJS + Express REST API (`/api/v1/*`, Swagger at `/api/docs`, Pino structured logging, `x-request-id` correlation IDs, Zod env validation).
- `packages/db` (`@crescent/db`): Shared Prisma client singleton re-exporting `@prisma/client` generated from the authoritative root `prisma/schema.prisma`.
- `packages/shared` (`@crescent/shared`): Shared TypeScript contracts and Zod schemas.

## Running Next.js and NestJS Together (Local Development)

1. Ensure PostgreSQL is running (`docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres`).
2. Terminal 1 — Existing Next.js frontend & legacy routes (`http://localhost:3000`):
   ```bash
   npm run dev
   ```
3. Terminal 2 — NestJS REST API (`http://localhost:4000/api/v1/health`, Swagger at `http://localhost:4000/api/docs`):
   ```bash
   npm run api:dev
   ```

## NestJS Scripts & Build Output

- `npm run api:typecheck` — TypeScript check for `@crescent/shared`, `@crescent/db`, and `@crescent/api`
- `npm run api:build` — Compiles `@crescent/shared`, `@crescent/db`, and `@crescent/api` (emitting `apps/api/dist/main.js` without test files)
- `npm run api:test` — Run Jest unit and Supertest integration tests
- `npm run api:start` — Run `node apps/api/dist/main.js`

In `NODE_ENV=production`, `@crescent/api` requires `DATABASE_URL`, `AUTH_SECRET` (>= 32 chars), `TRUST_PROXY_HEADERS="true"`, and explicit `CORS_ORIGIN` (no wildcards), and disables Swagger `/api/docs`.
