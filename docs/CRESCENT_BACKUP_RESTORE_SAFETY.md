# Crescent — Backup & Restore Safety Guide

## 1. Cross-Platform Scripts (`P2-05`)

- **Windows PowerShell:** `scripts/backup-db.ps1` and `scripts/restore-db.ps1`
- **Linux / macOS Bash:** `scripts/backup-db.sh` and `scripts/restore-db.sh`

## 2. Safety Controls Enforced on Restore

1. **Backup Validation:** Refuses missing, empty, or non-PostgreSQL SQL files before touching any database.
2. **Explicit Target Identification:** Refuses to run unless `-TargetDb` / `--target-db` (or `POSTGRES_DB`) and `-DbUser` / `--db-user` (or `POSTGRES_USER`) are explicitly provided.
3. **Production Name Guard:** Refuses to restore into any database whose name contains `prod` unless `-AllowProduction` / `--allow-production` is explicitly passed.
4. **Interactive & Automated Confirmation:** Displays container, target database, user, and backup file size, then requires typing the exact target database name interactively—or passing `-ConfirmRestore` / `--confirm-restore` for automated runs.
5. **Fail-Fast SQL Execution:** Executes `psql -v ON_ERROR_STOP=1` so any SQL error aborts immediately with a non-zero exit code.

## 3. Verified Test Evidence

- `scripts/backup-db.ps1` created a `728,024`-byte SQL dump of `truelysell`.
- `scripts/restore-db.ps1` exited `1` when `-TargetDb` was omitted (`NO_TARGET_EXIT=1`).
- `scripts/restore-db.ps1` exited `1` when targeting `truelysell_prod` without `-AllowProduction` (`PROD_GUARD_EXIT=1`).
- `scripts/restore-db.ps1 -TargetDb truelysell_restore_c1 -DbUser truelysell -ConfirmRestore` restored cleanly onto disposable `truelysell_restore_c1` (`RESTORE_EXIT=0`), after which `truelysell_restore_c1` was dropped without modifying `truelysell`.
