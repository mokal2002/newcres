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

4. **Start PostgreSQL via Docker:**
   ```bash
   docker compose up -d postgres
   ```

5. **Push Prisma schema, generate client, and seed demo data:**
   ```bash
   npx prisma db push
   npx prisma generate
   npm run db:seed
   ```

6. **Bootstrap the first `SUPER_ADMIN` account (CLI-only):**
   ```bash
   node scripts/bootstrap-super-admin.mjs superadmin@crescent.local "YourStrongPass123!"
   ```
   > Public registration (`/api/auth/register`) only permits `CUSTOMER` and `PROVIDER` accounts. Once an active `SUPER_ADMIN` exists, the bootstrap script refuses additional promotions unless `--force` is explicitly passed.

7. **Start the development server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) and verify health at [http://localhost:3000/api/health](http://localhost:3000/api/health).

---

## Default Seeded Accounts (Local Dev)

- **Admin**: `admin@truelysell.local` / `Admin123!`
- **Provider**: `provider@truelysell.local` / `Provider123!`
- **Staff**: `staff@crescent.local` / `Staff123!`
- **Customer**: `customer@truelysell.local` / `Customer123!`

---

## Verification & Testing

Run TypeScript check and production build:
```bash
npx tsc --noEmit
npm run build
```

Run isolated QA & Playwright suites (with the dev server running on `http://localhost:3000`):
```bash
node scripts/qa-seed.mjs
npx tsx scripts/qa-admin-superadmin.ts
npx tsx scripts/qa-marketplace-workflows.ts
npx tsx scripts/qa-product-features.ts
node scripts/qa-full-suite.mjs
npx playwright test
node scripts/qa-reset.mjs
```

---

## WordPress Migration

The migration script (`prisma/migrate-wp.ts`) reads `../truelysell/demo-content/demo-main/content.xml` and `redux.json` **read-only** and imports categories, locations, service listings, and platform settings:
```bash
npm run db:migrate-wp
```

---

## Full Docker Production Deployment

```bash
docker compose up -d --build
```
