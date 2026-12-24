# Crescent — Admin API Performance Audit & Rate Limiter Assessment

## 1. Admin API Findings & Remediation Table

| Route | Issue Identified | Remediation Implemented |
|---|---|---|
| `/api/admin/overview` | 4 separate `user.count()`, 4 separate `booking.count()`, plus unbounded `booking.findMany()` loading all bookings into Node.js for `activitySeries`; single-sum revenue without currency breakdown | Collapsed counts into `user.groupBy`, `service.groupBy`, `booking.groupBy`; replaced `findMany()` with PostgreSQL `DATE_TRUNC('day', "createdAt")` `$queryRaw`; added `revenueByCurrency` |
| `/api/admin/users` | Hardcoded `limit = 25`, no `pageSize` control or validation | Adopted `parsePaginationParams` (default `20`, max `100`, `400` on invalid values) + deterministic `[{ createdAt: "desc" }, { id: "desc" }]` ordering |
| `/api/admin/bookings` | Fixed `limit = 20`, no `pageSize` validation | Adopted `parsePaginationParams` (`20` default, `100` max) + `buildPaginationMeta` |
| `/api/admin/services` | Fixed `limit = 20`; unbounded `providers` & `categories` lookups | Adopted `parsePaginationParams` + bounded `providers` & `categories` (`take: 200`) |
| `/api/admin/finance` | Hardcoded `take: 100` on `transactions`, `bank-transfers`, `cod`, `wallets`, and `payouts` with no pagination | Added server-side pagination (`page`, `pageSize`, `total`, `totalPages`) across all views + frontend pagination controls in `payments-view.tsx`, `payouts/page.tsx`, `wallets/page.tsx` |
| `/api/admin/reports` | `refunds` was completely unbounded (`findMany()`); `earnings`, `sales`, `registrations` hardcoded `take: 200`; no currency grouping | Added `parsePaginationParams` (`20` default, `100` max) across all report types + `currencyTotals` `groupBy` |
| `/api/admin/audit-logs` | Fixed `limit = 25`, no `pageSize` validation | Adopted `parsePaginationParams` (`20` default, `100` max) |
| `/api/admin/verifications` | Unbounded `findMany()` | Added `parsePaginationParams` (`20` default, `100` max) |
| `/api/admin/deletion-requests` | Unbounded `findMany()` | Added `parsePaginationParams` (`20` default, `100` max) |
| `/api/admin/abuse-reports` | Unbounded `findMany()` | Added `parsePaginationParams` (`20` default, `100` max) |

## 2. Rate Limiter Assessment (`src/lib/rate-limit.ts`)

- **Current Implementation:** In-memory `Map<string, { count: number; resetAt: number }>` per Node.js process, protecting `POST /api/auth/login` (15/min), `POST /api/auth/register` (10/min), `POST /api/auth/forgot-password` (5/min), `POST /api/contact`, and `POST /api/newsletter`.
- **Single-Instance vs Multi-Instance:**
  - Single-instance Docker / Node.js deployments work cleanly with in-memory rate limiting.
  - Under horizontal scaling (multiple web containers behind a load balancer), each instance maintains an independent counter, allowing an attacker to multiply attempts by `N` instances, and container restarts reset counters.
- **Recommendation (Deferred Until Multi-Instance Scaling):**
  - Introduce a Redis-backed sliding-window/fixed-window rate limiter (`RATE_LIMIT_DRIVER=redis` with `REDIS_URL`) for authentication endpoints (`login`, `register`, `forgot-password`) while retaining the in-memory fallback for local single-node development. Do **not** add Redis until multi-instance deployment is planned.
