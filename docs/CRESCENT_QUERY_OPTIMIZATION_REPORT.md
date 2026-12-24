# Crescent — Database Query Optimization Report

## 1. Migration `0005_admin_scalability_indexes`

Added targeted composite indexes to support Admin pagination, filtering, and analytics without over-indexing write-heavy columns:

- **`User`**: `(role, createdAt)`, `(createdAt)`, `(walletBalance)`
- **`Service`**: `(status, createdAt)`, `(createdAt)`
- **`Booking`**: `(createdAt)`, `(paymentStatus, createdAt)`, `(status, createdAt)`
- **`Payment`**: `(createdAt)`, `(method, createdAt)`
- **`Commission`**: `(createdAt)`, `(providerId, createdAt)`
- **`AuditLog`**: `(entityType, createdAt)`
- **`RefundRequest`**: `(status, createdAt)`
- **`VerificationRequest`**: `(status, createdAt)`, `(createdAt)`
- **`AccountDeletionRequest`**: `(createdAt)`

Tested cleanly from scratch on disposable database `truelysell_mig_b4` and applied to local `truelysell` via `npx prisma migrate deploy`.

## 2. Aggregation & Query Plan Results (`EXPLAIN ANALYZE` on 17,500+ rows)

Measured on disposable `truelysell_scale_b4` (2,000 users, 500 staff, 2,000 services, 4,000 bookings, 3,000 payments, 4,000 notifications, 2,000 audit logs):

- **`users_role_createdAt`** (`WHERE role = 'PROVIDER' ORDER BY "createdAt" DESC LIMIT 20`):
  - Top-N heapsort, **actual time: 0.387–0.391 ms**, Memory: 27 kB.
- **`bookings_daily_agg`** (`DATE_TRUNC('day', "createdAt")`, 30-day window across 4,008 bookings):
  - `HashAggregate`, **actual time: 2.577–2.590 ms**, 30 grouped rows, Memory: 48 kB (eliminated transferring 4,008 rows to Node.js).
- **`payments_method_createdAt`** (`WHERE method = 'BANK_TRANSFER' ORDER BY "createdAt" DESC LIMIT 20`):
  - Top-N heapsort, **actual time: 0.361–0.365 ms**, Memory: 27 kB.
- **`audit_entity_createdAt`** (`WHERE "entityType" = 'Booking' ORDER BY "createdAt" DESC LIMIT 20`):
  - Top-N heapsort, **actual time: 0.701–0.705 ms**, Memory: 27 kB.
