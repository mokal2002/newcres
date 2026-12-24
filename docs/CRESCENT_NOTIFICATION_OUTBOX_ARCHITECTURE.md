# Crescent — Durable Notification Outbox Architecture

**Repository:** `https://github.com/mokal2002/newcres` (`main`)  
**Date:** 2026-12-24  
**Migration:** `prisma/migrations/0003_notification_outbox/migration.sql`

---

## 1. Event Producer Inventory

| Event | Recipient | Enqueued Atomically In |
|---|---|---|
| Booking created (`BOOKING_CREATED`) | Provider | `POST /api/bookings` |
| Initial staff assignment (`STAFF_ASSIGNED`) | Staff | `POST /api/bookings` |
| Open job offer (`JOB_OFFERED`) | Active provider staff | `PATCH /api/bookings/[id]` |
| Staff accept / decline (`STAFF_ACCEPTED` / `STAFF_REJECTED`) | Provider (+ Customer on accept) | `PATCH /api/bookings/[id]` |
| Manual staff assignment / reassignment (`STAFF_ASSIGNED`) | Staff + Customer | `PATCH /api/bookings/[id]` |
| Booking status update / reschedule / cancel / complete | Customer or Provider | `PATCH /api/bookings/[id]` |
| Direct message (`MESSAGE_RECEIVED`) | Conversation recipient | `POST /api/messages` |
| Payment confirmed (`PAYMENT_SUCCEEDED`) | Customer | `PaymentService.markPaymentSucceeded` |
| Refund processed / rejected (`REFUND_PROCESSED` / `REFUND_REJECTED`) | Customer | `PATCH /api/admin/refunds` |
| Payout disbursed / rejected (`PAYOUT_PAID` / `PAYOUT_REJECTED`) | Provider | `PATCH /api/payouts` |

---

## 2. Database Architecture & Transactional Guarantees

- **`NotificationOutbox` (`prisma/schema.prisma`)**:
  - `idempotencyKey` (`@unique`): Prevents duplicate outbox event creation on retries.
  - `status` (`OutboxStatus`: `PENDING`, `PROCESSING`, `SENT`, `RETRY`, `DEAD`).
  - `attemptCount`, `maxAttempts` (default `5`), `nextRetryAt`, `lockedAt`, `processedAt`, `lastError`.
  - Composite indexes on `(status, nextRetryAt)`, `(createdAt)`, and `(recipientId, status)`.
- **`Notification.outboxId` (`@unique`)**:
  - Guarantees at the PostgreSQL constraint level that one `NotificationOutbox` row can produce at most one `Notification` row.
- **Atomicity**:
  - Every business route calls `enqueueOutboxEvents(tx, events)` inside its `prisma.$transaction(...)`. If the business transaction rolls back, the outbox rows roll back. If outbox insertion fails, the business transaction rolls back.

---

## 3. Worker Processing, Backoff & Lease Recovery

- **Claiming (`src/lib/notifications-outbox.ts`)**:
  - `processOutboxBatch()` uses `SELECT id FROM "NotificationOutbox" ... FOR UPDATE SKIP LOCKED` inside a transaction to claim eligible `PENDING`/`RETRY` rows (`nextRetryAt <= NOW()`), transitioning them to `PROCESSING` with `lockedAt = NOW()`.
- **Exponential Backoff**:
  - Attempt 1: Immediate (`0s`)
  - Attempt 2: `30s`
  - Attempt 3: `2m` (`120s`)
  - Attempt 4: `10m` (`600s`)
  - Attempt 5: `30m` (`1,800s`)
  - Exhausting `maxAttempts` transitions the row to `DEAD` and logs the sanitized error without customer PII.
- **Crash / Lease Recovery**:
  - `recoverAbandonedOutboxEvents(120_000)` resets `PROCESSING` rows whose `lockedAt` is older than 2 minutes back to `RETRY` so crashed workers never strand events.

---

## 4. Operations, Startup & Monitoring

- **Run persistent worker**:
  ```bash
  npm run worker:notifications
  ```
- **Run single batch (cron / one-shot)**:
  ```bash
  npx tsx scripts/notification-worker.ts --once
  ```
- **Graceful Shutdown**: Handles `SIGINT` and `SIGTERM`, completing the active batch and disconnecting Prisma cleanly.
- **Admin Diagnostics (`GET / POST /api/admin/outbox`)**:
  - Protected by `requireAdmin()` (`ADMIN` / `SUPER_ADMIN`).
  - Returns status counts (`PENDING`, `PROCESSING`, `SENT`, `RETRY`, `DEAD`) and recent events without exposing sensitive `metadata` PII.
  - Supports manual retry (`{ action: "retry", id }`) and manual batch dispatch (`{ action: "process" }`) with `AuditLog` recording.

---

## 5. Known Limitations

- **Local Worker**: `npm run worker:notifications` (`tsx scripts/notification-worker.ts`, or `--once` for one-shot).
- **Production Worker**: `npm run worker:build` compiles `dist-worker/scripts/notification-worker.js` (pure Node.js, zero `tsx` devDependency) and runs via `npm run worker:start` or the dedicated `worker` service in `docker-compose.yml`, emitting structured JSON logs.
- In-app notifications are guaranteed via `NotificationOutbox`. Live SMTP email and Twilio SMS channels remain deferred (configuration-gated) and can be attached as additional outbox handlers without changing business transactions.
