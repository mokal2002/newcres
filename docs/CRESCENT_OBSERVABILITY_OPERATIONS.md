# Crescent — Observability & Operations Guide

## 1. Operational Session Visibility & Cleanup

Admins (`ADMIN` and `SUPER_ADMIN`) can query live session counts without exposing user tokens:
- **Endpoint:** `GET /api/admin/system?kind=sessions`
- **Response:** `{ activeCount, revokedCount, expiredCount }`
- **Bounded Cleanup (`SUPER_ADMIN` only):** `POST /api/admin/system` with `{ "kind": "cleanup-sessions", "limit": 500 }` deletes up to `limit` (max `1000`) expired sessions or sessions revoked more than 30 days ago, and records `CLEANUP_EXPIRED_SESSIONS` in `AuditLog`. Financial and audit records are never touched.

## 2. Optional Error Monitoring (`src/lib/error-monitoring.ts`)

- **Configuration:** Set `SENTRY_DSN` (or `ERROR_MONITORING_DSN`) in the environment.
- **Disabled by default:** When unset, `isErrorMonitoringEnabled()` is `false` and `captureException()` is a zero-overhead no-op. Local development and production startup never fail when monitoring is unconfigured.
- **Privacy & Deduplication:** `captureException()` strips sensitive keys (`password`, `token`, `cookie`, `authorization`, `secret`, `email`, `phone`, `address`) and uses a `WeakSet` to avoid duplicate submissions of the same error instance.

## 3. Notification Worker Observability

- Compiled production worker (`node dist-worker/scripts/notification-worker.js`) uses the shared Pino logger (`src/lib/logger.ts`), emitting structured JSON logs for `worker_started`, `batch_processed`, `notification_retry`, `notification_dead`, `batch_error`, `shutdown_signal`, and `worker_stopped`.
- Queue status (`PENDING`, `PROCESSING`, `RETRY`, `DEAD`, `SENT`) and manual retry/dispatch controls are available via `/api/admin/outbox`.

## 4. Operational Limitations

- `checkRateLimit()` (`src/lib/rate-limit.ts`) is in-memory per Node.js process; multi-instance horizontal scaling would require a shared Redis store in a future phase.
- `SENTRY_DSN` envelope dispatch uses a lightweight `fetch` client with a 3-second timeout rather than a heavy SDK; distributed performance tracing spans are not included.
- Live SMTP email and Twilio SMS integrations remain deferred (configuration-gated).
