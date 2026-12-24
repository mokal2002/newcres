#!/usr/bin/env bash
set -euo pipefail

BACKUP_FILE=""
TARGET_DB="${POSTGRES_DB:-}"
DB_USER="${POSTGRES_USER:-}"
CONTAINER="${POSTGRES_CONTAINER:-truelysell-postgres}"
CONFIRM_RESTORE="false"
ALLOW_PRODUCTION="false"

while [ $# -gt 0 ]; do
  case "$1" in
    --file) BACKUP_FILE="$2"; shift 2 ;;
    --target-db) TARGET_DB="$2"; shift 2 ;;
    --db-user) DB_USER="$2"; shift 2 ;;
    --container) CONTAINER="$2"; shift 2 ;;
    --confirm-restore) CONFIRM_RESTORE="true"; shift ;;
    --allow-production) ALLOW_PRODUCTION="true"; shift ;;
    *) echo "Unknown argument: $1" >&2; exit 1 ;;
  esac
done

if [ -z "$BACKUP_FILE" ] || [ ! -s "$BACKUP_FILE" ]; then
  echo "ERROR: Valid non-empty --file backup path is required." >&2
  exit 1
fi

if ! head -n 20 "$BACKUP_FILE" | grep -Eq "PostgreSQL database dump|SET |CREATE TABLE"; then
  echo "ERROR: File does not appear to be a valid PostgreSQL SQL dump: ${BACKUP_FILE}" >&2
  exit 1
fi

if [ -z "$TARGET_DB" ] || [ -z "$DB_USER" ]; then
  echo "ERROR: Refusing to restore without explicit --target-db (or POSTGRES_DB) and --db-user (or POSTGRES_USER)." >&2
  exit 1
fi

if echo "$TARGET_DB" | grep -qi "prod" && [ "$ALLOW_PRODUCTION" != "true" ]; then
  echo "ERROR: Refusing to restore into production-named database '${TARGET_DB}' without --allow-production." >&2
  exit 1
fi

echo "=== DATABASE RESTORE TARGET ==="
echo "Container : ${CONTAINER}"
echo "Database  : ${TARGET_DB}"
echo "User      : ${DB_USER}"
echo "Backup    : ${BACKUP_FILE}"
echo "==============================="

if [ "$CONFIRM_RESTORE" != "true" ]; then
  read -r -p "WARNING: This will overwrite '${TARGET_DB}'. Type '${TARGET_DB}' to confirm: " REPLY
  if [ "$REPLY" != "$TARGET_DB" ]; then
    echo "Restore aborted." >&2
    exit 1
  fi
fi

docker exec -i "$CONTAINER" psql -v ON_ERROR_STOP=1 -U "$DB_USER" -d "$TARGET_DB" < "$BACKUP_FILE"
echo "Database '${TARGET_DB}' restored successfully from ${BACKUP_FILE}."
