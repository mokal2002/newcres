# Crescent — Phase C1: Security Hardening Report

**Date:** 2026-12-25
**Scope:** Remediation of all P1 and P2 findings from `docs/CRESCENT_FINAL_PRODUCTION_READINESS_AUDIT.md`.

---

## 1. Protected Verification Documents (`P1-01`)

- **Files:** `src/lib/storage.ts`, `src/app/api/upload/route.ts`, `src/app/api/uploads/[...path]/route.ts`
- **Changes:**
  - `POST /api/upload` restricts `folder="verifications"` uploads to `PROVIDER`, `ADMIN`, and `SUPER_ADMIN` (`403` for `CUSTOMER`/`STAFF`) and writes a `.meta.json` ownership sidecar alongside the stored file (outside `SAFE_FILENAME_REGEX` so sidecars can never be served).
  - `GET /api/uploads/[...path]` enforces `requireAuth()` (`401` unauthenticated) for `PRIVATE_UPLOAD_FOLDERS` (`verifications`), verifies ownership (`meta.ownerId === user.id`, `User.verificationDocUrl`, or `VerificationRequest.documentUrl`) or `ADMIN`/`SUPER_ADMIN` role (`403` for other providers, customers, and staff), and serves with `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'`, and `Content-Disposition: attachment`.
  - Public folders (`services`, `avatars`, `categories`, `general`) continue serving without authentication.

---

## 2. Secure Password Reset (`P2-02`)

- **Files:** `src/app/api/auth/forgot-password/route.ts`, `prisma/schema.prisma`, `prisma/migrations/0006_invalidate_legacy_reset_tokens/migration.sql`
- **Changes:**
  - `POST /api/auth/forgot-password` generates 256-bit `crypto.randomBytes(32)` tokens, stores only `SHA-256(token)` in `User.resetToken`, applies configurable short expiry (`RESET_TOKEN_TTL_MINUTES`, default `30`), rate-limits both by IP (`5/min`) and email (`3/15min`), and always returns a generic response.
  - `PUT /api/auth/forgot-password` rate-limits by IP (`10/min`), hashes the submitted token, consumes it atomically inside `prisma.$transaction` via `updateMany({ where: { id, resetToken: tokenHash, resetTokenExpiry: { gt: now } } })` (preventing concurrent replay), and revokes all user sessions (`PASSWORD_RESET`).
  - Migration `0006_invalidate_legacy_reset_tokens` clears any pre-existing plaintext `resetToken` values and indexes `User.resetToken`.

---

## 3. Hardened Rate Limiter (`P1-02`)

- **File:** `src/lib/rate-limit.ts`
- **Changes:**
  - Added periodic expired-entry pruning (`pruneRateLimitStore()`) and a `MAX_ENTRIES = 10_000` cap to prevent unbounded memory growth.
  - `getClientIp()` ignores arbitrary `x-forwarded-for` / `x-real-ip` headers unless `TRUST_PROXY_HEADERS="true"` is explicitly configured, and extracts the rightmost hop when trusted.
  - Structured Pino warning logged on rate-limit rejections without exposing PII/secrets.
  - **Limitation:** In-memory counters reset on process restart and are per-instance; adopt Redis (`RATE_LIMIT_DRIVER=redis`) before scaling to multiple web replicas.

---

## 4. Verification Results

- `scripts/qa-production-security.ts`: **5 / 5 PASS**
- `scripts/qa-session-security.ts`: **10 / 10 PASS** (updated for SHA-256 reset token hashing)
- Production Docker verification (`crescent-prod-test:c1`): verified `services` image (`200` after container recreation), `verifications` PDF (`401` unauthenticated), `WORKER_HEARTBEAT=HEALTHY`, and web uptime while worker was stopped.
