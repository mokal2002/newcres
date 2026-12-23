# Crescent — Database Migration Strategy

**Updated:** 2026-12-23  
**Database Engine:** PostgreSQL 16  
**ORM:** Prisma ORM v6 (`prisma` / `@prisma/client` `6.19.3`)

---

## 1. Migration Architecture

Crescent uses **committed SQL migrations** in `prisma/migrations/` managed via Prisma Migrate (`prisma migrate deploy` for staging/production and `prisma migrate diff` / `prisma migrate dev` for schema evolution).

`prisma db push` and `prisma migrate reset` must **never** be used against staging, production, or shared databases containing live data.

### Committed Migrations
1. `prisma/migrations/0000_init/migration.sql` — Baseline migration capturing the full Crescent initial schema (all 30+ models, enums, indexes, and constraints).
2. `prisma/migrations/0001_retention_scheduling_currency/migration.sql` — Hardens financial/audit foreign-key retention (`RESTRICT` / `SET NULL`), adds `RefundRequest.bookingId` foreign key (with safe orphan cleanup), adds `StaffMember.userId` unique FK, adds scheduling rules (`workingHours`, `holidayDates`, `leaveDates`, `serviceIds`, `bookingBufferMinutes`, `minBookingNoticeMinutes`, `maxAdvanceBookingDays`, `timezone`), and adds `currency` / `unitPrice` snapshots (`INR` default).

---

## 2. Fresh Database Initialization

On a brand-new empty PostgreSQL database:
```bash
npx prisma migrate deploy
npx prisma generate
node scripts/bootstrap-super-admin.mjs admin@yourdomain.com "<StrongPassword>"
```

---

## 3. Baselining an Existing Pre-Migration Database

If an existing environment was previously provisioned using `prisma db push` and matches the `0000_init` schema without `_prisma_migrations`:
1. Take a full `pg_dump` backup first (`.\scripts\backup-db.ps1` or `pg_dump`).
2. Mark the baseline migration as applied without re-executing `0000_init`:
   ```bash
   npx prisma migrate resolve --applied 0000_init
   ```
3. Apply subsequent migrations safely:
   ```bash
   npx prisma migrate deploy
   ```
4. Verify status:
   ```bash
   npx prisma migrate status
   ```

---

## 4. Authoring Future Schema Changes

1. Edit `prisma/schema.prisma`.
2. Generate a new migration SQL script cleanly (avoiding UTF-8 BOM on Windows PowerShell):
   ```bash
   npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script
   ```
   Save into `prisma/migrations/<YYYYMMDDHHMMSS>_<name>/migration.sql` (UTF-8 without BOM).
3. Test the migration against:
   - A fresh disposable PostgreSQL database (`prisma migrate deploy`).
   - A cloned copy of the local/staging database (`pg_dump | psql` + `prisma migrate deploy` + row-count verification).
4. Commit `prisma/schema.prisma` and `prisma/migrations/` together.

---

## 5. Verification Results (2026-12-23)

| Test Target | Procedure | Result | Row Count Integrity |
|---|---|---|---|
| Fresh Disposable DB (`truelysell_mig_fresh`) | `prisma migrate deploy` (`0000_init` + `0001`) | **PASS** — `Database schema is up to date!` | N/A (empty start) |
| Cloned Local DB (`truelysell_mig_copy`) | `pg_dump truelysell` -> `psql` -> `prisma migrate deploy` (`0001`) | **PASS** — `Database schema is up to date!` | Before: `13` users, `7` services, `23` bookings → After: `13` users, `7` services, `23` bookings |
| Restored Backup DB (`truelysell_mig_restore`) | Restored `crescent_local_backup_20261223_225808.sql` -> `migrate resolve --applied 0000_init` -> `migrate deploy` | **PASS** — `Database schema is up to date!` | All pre-migration rows preserved |
| Live Local DB (`truelysell`) | `migrate resolve --applied 0000_init` -> `migrate deploy` (`0001`) | **PASS** — `Database schema is up to date!` | `@crescent.local` dataset intact |
