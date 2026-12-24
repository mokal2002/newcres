#!/usr/bin/env bash
set -euo pipefail

OUT_DIR="${1:-backups}"
CONTAINER="${POSTGRES_CONTAINER:-truelysell-postgres}"
DB_USER="${POSTGRES_USER:?POSTGRES_USER is required}"
DB_NAME="${POSTGRES_DB:?POSTGRES_DB is required}"

mkdir -p "$OUT_DIR"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
OUT_FILE="${OUT_DIR}/${DB_NAME}-${TIMESTAMP}.sql"

echo "Creating PostgreSQL backup from container='${CONTAINER}' db='${DB_NAME}'..."
docker exec "$CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" --clean --if-exists > "$OUT_FILE"

if [ ! -s "$OUT_FILE" ]; then
  echo "ERROR: Backup file is empty: ${OUT_FILE}" >&2
  exit 1
fi

echo "Database backup created: ${OUT_FILE}"
