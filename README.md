# TruelySell Modern Marketplace

Production-ready Next.js App Router + PostgreSQL + Prisma + Tailwind CSS v4 + shadcn/ui migration of the **TruelySell** WordPress service marketplace.

## Tech Stack
- **Frontend**: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, shadcn/ui, Lucide Icons, Framer Motion, `next-themes`
- **Backend**: Next.js Route Handlers (`/api/*`), PostgreSQL 16, Prisma ORM v6, Zod validation, `bcryptjs` + HTTP-only JWT sessions (`jose`), rate limiting
- **Payments**: Stripe Checkout + Webhook verification (with built-in sandbox checkout fallback when `STRIPE_SECRET_KEY` is unset)
- **Infrastructure**: Docker & Docker Compose

## Quick Start (Local / Docker)

1. **Copy environment variables:**
   ```bash
   cp .env.example .env
   ```

2. **Start PostgreSQL via Docker:**
   ```bash
   docker compose up -d postgres
   ```

3. **Run Prisma migrations & seed (including WordPress `demo-main/content.xml` import):**
   ```bash
   npx prisma migrate dev --name init
   npm run db:seed
   ```

4. **Start the development server:**
   ```bash
   npm run dev
   ```

## WordPress Migration

The migration script (`prisma/migrate-wp.ts`) reads `../truelysell/demo-content/demo-main/content.xml` and `redux.json` **read-only** (never modifying the original WordPress files) and imports:
- Categories (`listing_category`) & Locations (`region`)
- Service listings (`listing` post type & `_normal_price`, `_friendly_address`, `_instant_booking`, `_featured`, `_phone`, `_email` postmeta)
- Platform settings (`commission_rate`, `currency`)

Run standalone:
```bash
npm run db:migrate-wp
```

## Default Seeded Accounts
- **Admin**: `admin@truelysell.local` / `Admin123!`
- **Provider**: `provider@truelysell.local` / `Provider123!`
- **Customer**: `customer@truelysell.local` / `Customer123!`

## Full Docker Production Deployment
```bash
docker compose up -d --build
```
