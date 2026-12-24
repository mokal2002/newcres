# Crescent — Structured Application Logging

## 1. Central Logger (`src/lib/logger.ts`)

Crescent uses **Pino** configured in `src/lib/logger.ts` (`next.config.ts` marks `pino` in `serverExternalPackages`):
- **Output format:** Structured JSON with ISO timestamps (`pino.stdTimeFunctions.isoTime`), `service: "crescent"`, `env`, `component`, and serialized `err` objects (`pino.stdSerializers.err`).
- **Log level:** Configurable via `LOG_LEVEL` (default `"info"`, `"warn"` in `test`).
- **Child loggers:** `createLogger(component, { requestId, ... })` attaches consistent component and correlation context across API routes and the Notification Outbox worker.

## 2. Sensitive-Data Redaction

Pino's built-in `redact` option replaces sensitive fields with `"[REDACTED]"` before serialization:
- Passwords & hashes: `password`, `currentPassword`, `newPassword`, `passwordHash`
- Tokens & auth headers: `token`, `resetToken`, `verificationToken`, `otp`, `code`, `jwt`, `sessionToken`, `cookie`, `cookies`, `authorization`
- Secrets & keys: `secret`, `apiKey`, `stripeSecretKey`, `stripeWebhookSecret`, `razorpayKeySecret`, `razorpayWebhookSecret`, `smtpPass`
- Nested variants (`*.password`, `*.token`, `*.secret`, `*.cookie`, `*.authorization`, `headers.cookie`, `headers.authorization`, `req.headers.cookie`, `req.headers.authorization`)
- Client IP addresses are masked via `maskIpAddress()` (e.g., IPv4 `/24` masking) before persistence or logging.
- Full request bodies are never logged.

## 3. Request Correlation

- `getRequestId(request)` reads a validated `x-request-id` or `x-correlation-id` header (`^[a-zA-Z0-9._-]{8,64}$`) or generates a fresh `crypto.randomUUID()`.
- `attachRequestId(response, requestId)` sets the `x-request-id` response header on traced endpoints (auth, bookings, payments, admin operations) so failed requests can be matched directly to server logs.

## 4. Structured Business & Security Events

| Event | Component | Purpose |
|---|---|---|
| `login_success` / `login_failed` | `api.auth.login` | Auth visibility & rate-limit/suspension tracking |
| `user_registered` | `api.auth.register` | Account creation |
| `logout` / `session_revoked` | `api.auth.logout`, `api.auth.sessions`, `auth` | Session lifecycle & revocation |
| `password_changed` / `password_reset` | `api.auth.change-password`, `api.auth.forgot-password` | Credential updates & forced revocation |
| `account_suspended` / `user_role_changed` | `api.admin.users` | Administrative security actions (alongside `AuditLog`) |
| `booking_created` | `api.bookings` | Booking creation correlation |
| `payment_checkout_initiated` / `payment_failed` / `payment_webhook_processed` | `api.payments.*` | Payment lifecycle & rejection visibility |
| `refund_processed` | `api.admin.refunds` | Refund administration |
| `notification_retry` / `notification_dead` | `notifications-outbox` | Outbox retry & dead-letter visibility |
| `worker_started` / `batch_processed` / `batch_error` / `shutdown_signal` / `worker_stopped` | `notification-worker` | Production worker health & lifecycle |

> **Note:** Application logs complement — and never replace — the PostgreSQL `AuditLog` table used for security-sensitive administrative actions.
