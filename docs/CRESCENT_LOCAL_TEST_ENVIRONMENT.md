# Crescent — Local Development & Test Environment Guide

**Updated**: 2026-12-23  
**Database**: Local PostgreSQL (`localhost:5433`, database `truelysell`, Docker service `truelysell-postgres`)

> **WARNING — DESTRUCTIVE OPERATIONS**: The database reset procedure (`TRUNCATE ... RESTART IDENTITY CASCADE`) deletes **all rows** from local application tables. Never run database reset commands against staging, production, or any remote database.

---

## 1. Test Account Directory (`@crescent.local`)

All test accounts use `@crescent.local` and share the password configured via `QA_SEED_PASSWORD`:

| Role | Email | Ownership / Scope |
|---|---|---|
| `SUPER_ADMIN` | `qa-superadmin@crescent.local` | Full platform & privileged system control (bootstrapped via `scripts/bootstrap-super-admin.mjs`) |
| `ADMIN` | `qa-admin@crescent.local` | Marketplace operations & provider oversight (blocked from `SUPER_ADMIN`-only endpoints) |
| `PROVIDER` (Provider A) | `qa-provider-a@crescent.local` | Owns `qa-deep-clean-service`, `qa-plumbing-check-mumbai`, PINs `400001`/`400002`, Staff A1 & A2 |
| `PROVIDER` (Provider B) | `qa-provider-b@crescent.local` | Owns `qa-appliance-repair-delhi`, `qa-electrical-wiring-delhi`, PINs `110001`/`110002`, Staff B1 & B2 |
| `STAFF` (Provider A) | `qa-staff-a1@crescent.local`, `qa-staff-a2@crescent.local` | Linked exclusively to `qa-provider-a@crescent.local` |
| `STAFF` (Provider B) | `qa-staff-b1@crescent.local`, `qa-staff-b2@crescent.local` | Linked exclusively to `qa-provider-b@crescent.local` |
| `CUSTOMER` | `qa-customer-1@crescent.local`, `qa-customer-2@crescent.local`, `qa-customer-3@crescent.local` | Customer accounts for discovery, booking, reviews, and messaging |

---

## 2. QA Password Configuration

- Never commit real or test passwords to Git.
- Set `QA_SEED_PASSWORD` in your local `.env` file (ignored by Git) or export it in your shell before seeding:
  ```env
  QA_SEED_PASSWORD="your-local-qa-password"
  ```
- See `.env.example` for the `QA_SEED_PASSWORD` placeholder.

---

## 3. Seed & Reset Commands

```bash
# Seed or idempotently refresh the @crescent.local test dataset
node scripts/qa-seed.mjs

# Remove ONLY @crescent.local QA accounts & QA_* coupons (preserves schema & non-QA data)
node scripts/qa-reset.mjs
```

### Seeded Dataset Overview
- **Categories (4)**: Home Cleaning (`cleaning`), Appliance Repair (`appliance`), Plumbing (`plumbing`), Electrical Services (`electrical`)
- **Services (4)**: 2 owned by Provider A (`400001`/`400002`), 2 owned by Provider B (`110001`/`110002`)
- **Bookings (8 scenarios `CR-SEED-01` .. `CR-SEED-08`)**: New `PENDING`, Pending Provider Acceptance, Pending Staff Assignment (`PENDING`), Offered-to-Staff (`OFFERED`), Accepted Assignment (`ACCEPTED`), Rejected Assignment (`REJECTED`), Completed (`COMPLETED` + `PAID` + `Commission`), and Cancelled (`CANCELLED`)

---

## 4. Backup, Restore & Full Local Reset

```bash
# 1. Create a local pg_dump backup before resetting
docker exec truelysell-postgres pg_dump -U truelysell -d truelysell > backup_local.sql

# 2. Restore from backup (into an empty/target local database)
docker exec -i truelysell-postgres psql -U truelysell -d truelysell < backup_local.sql
```

---

## 5. Verification & Regression Test Suites

```bash
npx prisma generate
npx tsc --noEmit
npm run build

# Automated API & Workflow Suites (against http://localhost:3000)
npx tsx scripts/qa-provider-operations.ts
npx tsx scripts/qa-multi-provider-isolation.ts
npx tsx scripts/qa-admin-superadmin.ts
npx tsx scripts/qa-marketplace-workflows.ts
npx tsx scripts/qa-product-features.ts
node scripts/qa-full-suite.mjs
npx playwright test
```
