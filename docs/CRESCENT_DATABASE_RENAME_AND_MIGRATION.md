# Crescent Database Rename & Credential Migration Report

**Date:** 2026-12-26  
**Source Database:** `truelysell` (user `truelysell`, retained intact for rollback)  
**Target Database:** `crescent` (role `crescent_app`, cryptographically generated `CRESCENT_DB_PASSWORD` stored only in `.env`)

---

## 1. Migration Execution & Verification

1. **Backup Created & Verified:** `backups/truelysell-pre-crescent-rename.sql` (`423,450` bytes via `pg_dump --no-owner --no-acl`).
2. **Role & Database Created:** Created `crescent_app` (`LOGIN` with 24-byte cryptographic random password) and database `crescent` owned by `crescent_app`.
3. **Data Restored:** Restored `truelysell-pre-crescent-rename.sql` into `crescent` as `crescent_app`.
4. **Prisma Status:** `npx prisma migrate status` against `crescent` reported `8 migrations found in prisma/migrations`, `Database schema is up to date!` (no migrations re-run).
5. **Backup & Restore Script Verification:** `scripts/backup-db.ps1` created `backups/crescent-20261226-015241.sql` (`896,142` bytes), and `scripts/restore-db.ps1 -TargetDb crescent_restore_e4 -DbUser crescent_app -ConfirmRestore` restored cleanly (`RESTORE_EXIT=0`), after which `crescent_restore_e4` was dropped.

---

## 2. Record Counts Before (`truelysell`) vs After (`crescent`)

| Table | Before (`truelysell`) | After (`crescent`) |
|---|---|---|
| `User` | 30 | 30 |
| `Service` | 33 | 33 |
| `Booking` | 80 | 80 |
| `Payment` | 32 | 32 |
| `Commission` | 27 | 27 |
| `Payout` | 2 | 2 |
| `RefundRequest` | 8 | 8 |
| `CustomerAddress` | 1 | 1 |
| `StaffMember` | 24 | 24 |
| `VerificationRequest` | 1 | 1 |
| `NotificationOutbox` | 186 | 186 |
| `AuditLog` | 98 | 98 |
| `_prisma_migrations` | 8 | 8 |

---

## 3. Rollback Procedure

The original `truelysell` database and `truelysell` role were **not** dropped. To roll back locally:
1. Point `.env` `DATABASE_URL` back to `truelysell`.
2. Restart the application and worker.
*(Only drop the old `truelysell` database/role after explicit final owner approval.)*
