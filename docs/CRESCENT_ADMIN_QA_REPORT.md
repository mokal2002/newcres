# Crescent — Admin & Super Admin QA Report

**Date**: 2026-12-22  
**Baseline**: Post-commit `e164b4e`  
**Roles Tested**: `CUSTOMER`, `PROVIDER`, `STAFF`, `ADMIN`, `SUPER_ADMIN`

---

## 1. Completed Enhancements

1. **`SUPER_ADMIN` Role & Privilege Separation**
   - Added `SUPER_ADMIN` to `enum UserRole` in `prisma/schema.prisma` and synced to PostgreSQL.
   - Added `requireSuperAdmin()` and `isAdminRole()` helpers in `src/lib/admin.ts`.
   - Restricted Super Admin-only mutations to `SUPER_ADMIN` (`ADMIN` receives `403 Forbidden`):
     - `PATCH /api/admin/roles` (permission matrix edits)
     - `PATCH /api/admin/users` (user role promotion/demotion & modifying `ADMIN`/`SUPER_ADMIN` accounts)
     - `POST /api/admin/finance` (manual `WalletLedger` credit/debit adjustments)
     - `POST /api/admin/system` (`revalidate` cache clear) & `PATCH /api/admin/system` (`plugin` toggles)
   - Updated all admin/shared server routes and dashboard UI components to support both `ADMIN` and `SUPER_ADMIN`.

2. **Admin Booking Management Hardening (`src/app/api/admin/bookings/route.ts`)**
   - Added `staffId` assignment with provider-ownership validation.
   - Added terminal-state `409 Conflict` lock preventing modifications to `COMPLETED` or `CANCELLED` bookings.

---

## 2. Role & Security Verification (`scripts/qa-admin-superadmin.ts`)

| Check | Result |
|---|---|
| All 5 roles (`CUSTOMER`, `PROVIDER`, `STAFF`, `ADMIN`, `SUPER_ADMIN`) authenticate cleanly | **PASS** |
| `CUSTOMER`, `PROVIDER`, `STAFF` blocked from `/api/admin/*` (`403`) & `/admin` (`307`) | **PASS** |
| `ADMIN` accesses `/api/admin/overview` with real DB metrics & `activitySeries` | **PASS** |
| `ADMIN` blocked (`403`) from `PATCH /api/admin/roles`, user role change, wallet adjust, cache clear, plugin toggles | **PASS** |
| `SUPER_ADMIN` executes role matrix read, cache revalidation, and ledger-backed wallet adjustment | **PASS** |
| Admin booking staff assignment (`200`) and terminal state lock (`409`) | **PASS** |
| Sampled Super Admin UI routes (`/admin`, `/users`, `/roles`, `/bookings`, `/wallets`, `/reports`, `/pages`, `/website-settings`, `/audit-logs`) return HTTP `200` | **PASS** |
| Public `POST /api/auth/register` rejects `ADMIN` and `SUPER_ADMIN` role escalation (`400`) | **PASS** |
| `scripts/bootstrap-super-admin.mjs` CLI bootstrap process documented & verified | **PASS** |

---

## 3. Incomplete / Blocked Functionality

- **Live External Payment Processing & Live SMTP/SMS Delivery**: Intentionally paused/deferred per project scope; Sandbox, Stripe, and Razorpay abstractions remain intact.
- **Automated Regression Suite Summary**:
  - `npx tsc --noEmit`: Pass (0 errors)
  - `npm run build`: Pass (57/57 static pages + dynamic/API routes)
  - `scripts/qa-admin-superadmin.ts`: **8 / 8 passed**
  - `scripts/qa-marketplace-workflows.ts`: **8 / 8 passed**
  - `scripts/qa-product-features.ts`: **6 / 6 passed**
  - `e2e-test.mjs`: **38 / 38 passed**
  - `npx playwright test`: **16 / 16 passed**
  - `scripts/qa-full-suite.mjs`: **23 / 23 passed** (verified after rate-limit cooldown)
