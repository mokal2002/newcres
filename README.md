# Crescent — On-Demand Local Service Marketplace

Modern full-stack service marketplace built with **Next.js 16 (App Router)**, **React 19**, **TypeScript**, **Tailwind CSS v4**, **shadcn/ui (New York)**, **Prisma ORM v6**, and **PostgreSQL 16**.

---

## System Requirements

- **Node.js**: `v20.x` or `v22.x` LTS
- **npm**: `v10.x` or newer
- **PostgreSQL**: `16.x` (local instance or via **Docker Desktop** / Docker Engine + Docker Compose)
- **Git**: for cloning and version control
- **Playwright Browsers** *(optional, for UI E2E tests)*: installed via `npx playwright install chromium`

---

## Tech Stack

- **Frontend**: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, shadcn/ui, Lucide Icons, Framer Motion, `next-themes` (Light & Dark modes)
- **Backend**: Next.js Route Handlers (`/api/*`), PostgreSQL 16, Prisma ORM v6, Zod validation, `bcryptjs` + HTTP-only JWT sessions (`jose`), rate limiting, `AuditLog`
- **Roles & RBAC**: `CUSTOMER`, `PROVIDER`, `STAFF`, `ADMIN`, `SUPER_ADMIN`
- **Payments**: Provider-independent `PaymentGateway` (`StripeGateway`, `RazorpayGateway`, and built-in `SandboxGateway` fallback for local testing)
- **Infrastructure**: Docker & Docker Compose, `/api/health` readiness endpoint

---

## Installation & Local Setup

1. **Clone the repository and enter the app directory:**
   ```bash
   git clone https://github.com/mokal2002/newcres.git
   cd newcres
   ```

2. **Install Node dependencies:**
   ```bash
   npm install
   ```

3. **Configure environment variables:**
   ```bash
   cp .env.example .env
   ```
   Update `.env` as needed:
   - `DATABASE_URL` — PostgreSQL connection string (default matches `docker-compose.yml` on port `5433`)
   - `AUTH_SECRET` — strong 32+ character random secret for JWT signing
   - `NEXT_PUBLIC_APP_URL` — `http://localhost:3000`
   - `PAYMENT_GATEWAY` — `sandbox` (for local testing), `stripe`, or `razorpay`

4. **Start PostgreSQL via Docker (local dev override exposes port `5433`):**
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres
   ```

5. **Apply committed Prisma migrations, generate client, and optionally seed local QA data:**
   ```bash
   npx prisma migrate deploy
   npx prisma generate
   ```
   For local development/QA only (requires `QA_SEED_PASSWORD` in `.env`):
   ```bash
   node scripts/qa-seed.mjs
   ```

6. **Bootstrap the first `SUPER_ADMIN` account (CLI-only):**
   ```bash
   node scripts/bootstrap-super-admin.mjs superadmin@crescent.local "YourStrongPass123!"
   ```
   > Public registration (`/api/auth/register`) only permits `CUSTOMER` and `PROVIDER` accounts. Once an active `SUPER_ADMIN` exists, the bootstrap script refuses additional promotions unless `--force` is explicitly passed.

7. **Start the development server (and optional local outbox worker):**
   ```bash
   npm run dev
   ```
   In a separate terminal for local background outbox processing (development only, uses `tsx`):
   ```bash
   npm run worker:notifications
   ```
   Open [http://localhost:3000](http://localhost:3000) and verify health at [http://localhost:3000/api/health](http://localhost:3000/api/health).

---

## Local QA Accounts (`@crescent.local`)

All local QA accounts are created by `node scripts/qa-seed.mjs` using the password configured in `QA_SEED_PASSWORD` (never committed to Git). See [docs/CRESCENT_LOCAL_TEST_ENVIRONMENT.md](docs/CRESCENT_LOCAL_TEST_ENVIRONMENT.md) for the full directory:

- **Super Admin**: `qa-superadmin@crescent.local` (bootstrapped via `scripts/bootstrap-super-admin.mjs`)
- **Admin**: `qa-admin@crescent.local`
- **Providers**: `qa-provider-a@crescent.local`, `qa-provider-b@crescent.local`
- **Staff**: `qa-staff-a1@crescent.local`, `qa-staff-a2@crescent.local`, `qa-staff-b1@crescent.local`, `qa-staff-b2@crescent.local`
- **Customers**: `qa-customer-1@crescent.local`, `qa-customer-2@crescent.local`, `qa-customer-3@crescent.local`

> **Production Note:** Do **not** run `qa-seed.mjs` or `db:seed` in production. Use `node scripts/bootstrap-super-admin.mjs <email> "<strong-password>"` to create the initial production `SUPER_ADMIN`.

---

## Verification & Testing

Run TypeScript, ESLint, and production build checks:
```bash
npx tsc --noEmit
npm run lint
npm run build
```

Run isolated QA & Playwright suites (with the dev/production server running on `http://localhost:3000`):
```bash
npx tsx scripts/qa-phase-a.ts
npx tsx scripts/qa-scheduling-ui.ts
npx tsx scripts/qa-industry-audit.ts
npx tsx scripts/qa-provider-operations.ts
npx tsx scripts/qa-multi-provider-isolation.ts
npx tsx scripts/qa-admin-superadmin.ts
npx tsx scripts/qa-marketplace-workflows.ts
npx tsx scripts/qa-product-features.ts
npx tsx scripts/qa-payment-audit-tests.ts
node scripts/qa-payment-gateway-tests.mjs
node scripts/qa-full-suite.mjs
npx playwright test
```

---

## WordPress Migration

The migration script (`prisma/migrate-wp.ts`) reads `../truelysell/demo-content/demo-main/content.xml` and `redux.json` **read-only** and imports categories, locations, service listings, and platform settings:
```bash
npm run db:migrate-wp
```

---

## Full Docker Production Deployment

Builds the production image containing both the Next.js standalone web server (`app`: `node server.js`) and the compiled notification worker (`worker`: `node dist-worker/scripts/notification-worker.js`, built without `tsx` devDependencies):
```bash
docker compose up -d --build
```
