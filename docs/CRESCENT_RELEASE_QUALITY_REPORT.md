# Crescent — Release Quality, Migration & Data Protection Report

**Repository:** `https://github.com/mokal2002/newcres` (`main`)  
**Date:** 2026-12-23  
**Database:** Local PostgreSQL 16 (`localhost:5433`, DB `truelysell`, `@crescent.local` QA dataset preserved)

---

## 1. Executive Summary

This phase hardened Crescent's database upgrade path, financial/audit data retention, ESLint code quality, scheduling business rules, currency consistency, and developer documentation.

Key outcomes:
- **Prisma Migrations**: Established `prisma/migrations/0000_init` (baseline) and `prisma/migrations/0001_retention_scheduling_currency`, verified across a fresh disposable DB, a cloned local DB (`13` users / `7` services / `23` bookings preserved), a restored backup DB, and the live local DB.
- **Financial & Audit Retention**: Replaced dangerous `onDelete: Cascade` rules on `Booking`, `Payment`, `Commission`, `Payout`, `RefundRequest`, `WalletLedger`, `AuditLog`, `Service.provider`, and `MembershipTransaction` with `onDelete: Restrict` (and `SetNull` on optional `StaffMember.user` / `Booking.staff` / `Commission.payout`). Provider `DELETE /api/services/[id]` now archives services with bookings instead of deleting.
- **ESLint Cleanup**: Reduced ESLint violations from **59 errors, 19 warnings** down to **0 errors, 15 warnings**.
- **Scheduling Business Rules**: Added `validateSchedulingRules()` enforcing weekly working hours, provider holiday dates, staff leave dates, staff-to-service skill compatibility, booking buffer minutes, minimum booking notice, and maximum advance-booking window alongside interval overlap and advisory locks.
- **Currency Consistency**: Added `currency` (`INR` default) and `unitPrice` snapshots to `Service`, `Booking`, `Commission`, `RefundRequest`, `WalletLedger`, `Payment`, `Payout`, and `MembershipTransaction`; `PaymentService` reads `booking.currency` so changing `DEFAULT_CURRENCY` never reinterprets historical or pending transactions.
- **Documentation**: Updated `README.md`, `DEPLOYMENT.md`, and created `CRESCENT_DATABASE_MIGRATION_STRATEGY.md` and `CRESCENT_DATA_RETENTION_POLICY.md`.

---

## 2. Verification & Test Suite Matrix

| Suite / Check | Result | Scope & Notes |
|---|---|---|
| `npx prisma generate` | **PASS** | Prisma Client `6.19.3` generated cleanly |
| `npx tsc --noEmit` | **PASS (0 errors)** | Full strict TypeScript check |
| `npm run lint` | **PASS (0 errors, 15 warnings)** | Down from 59 errors; remaining 15 warnings are `react-hooks/exhaustive-deps` & `@next/next/no-img-element` / unused param hints |
| `npm run build` | **PASS (exit 0)** | Next.js 16.5.3 Turbopack production build (57 routes) |
| Prisma Migration — Fresh DB (`truelysell_mig_fresh`) | **PASS** | `0000_init` + `0001_retention_scheduling_currency` applied (`prisma migrate deploy`) |
| Prisma Migration — Cloned DB (`truelysell_mig_copy`) | **PASS** | `13` users, `7` services, `23` bookings preserved 1:1 |
| Prisma Migration — Restored Backup (`truelysell_mig_restore`) | **PASS** | Restored `pg_dump`, resolved `0000_init`, deployed `0001` cleanly |
| `scripts/qa-industry-audit.ts` | **10 / 10 PASS** | Past date, overlap, multi-staff, no dup notifs, staff double-book, offered PII redaction, reschedule, verified reviews, Phase 4 scheduling rules, Phase 2 archive-on-delete & Phase 5 currency snapshot |
| `scripts/qa-provider-operations.ts` | **5 / 5 PASS** | Provider PIN codes, service ownership/IDOR, staff CRUD, lifecycle, admin oversight |
| `scripts/qa-multi-provider-isolation.ts` | **6 / 6 PASS** | Independent Provider A/B isolation & Workflow A/B atomic claim |
| `scripts/qa-admin-superadmin.ts` | **8 / 8 PASS** | 5-role RBAC separation, audit logs, role matrix, wallet ledger |
| `scripts/qa-marketplace-workflows.ts` | **8 / 8 PASS** | Discovery, slot collision, booking lifecycle, review/reply, messaging |
| `scripts/qa-product-features.ts` | **6 / 6 PASS** | Password change, verification, deletion request, reschedule, refund, CMS |
| `scripts/qa-payment-audit-tests.ts` | **15 / 15 PASS** | Gateway switching, concurrency, webhook idempotency, currency mismatch, 7-step refund lifecycle |
| `scripts/qa-payment-gateway-tests.mjs` | **11 / 11 PASS** | Gateway HTTP endpoints, webhook HMAC verification, IDOR |
| `scripts/qa-full-suite.mjs` | **23 / 23 PASS** | Auth, RBAC, SQLi/XSS, concurrent refund & booking, negative wallet guard |
| `scratch/e2e-test.mjs` | **38 / 38 PASS** | Full backend E2E across public, customer, provider, and admin APIs |
| `npx playwright test` | **16 / 16 PASS** | 6 responsive viewports (`1920x1080` to `360x800`), 5 roles, Razorpay Checkout.js UI |

---

## 3. Remaining Risks & Deferred Items

1. **External Live Gateways & Messaging (Deferred)**: Live Stripe/Razorpay merchant keys, live SMTP email delivery, and Twilio SMS remain unconfigured; local verification uses `SandboxGateway` and signature/payload unit checks.
2. **In-Memory Rate Limiter**: `src/lib/rate-limit.ts` uses a single-process `Map`; multi-instance production deployments will need Redis-backed rate limiting (Roadmap Phase C2).
3. **Notification Outbox**: In-app notifications are persisted in PostgreSQL, while SMTP/SMS retry outbox remains on the P2/P3 roadmap (Phase C1).
4. **Provider UI for Working Hours / Holidays**: Backend scheduling rules (`workingHours`, `holidayDates`, `leaveDates`, `serviceIds`, `bookingBufferMinutes`) are schema-backed and enforced in `src/lib/scheduling.ts` and `/api/bookings*`; dedicated provider dashboard UI forms for editing weekly hours and holiday calendars can be exposed in the next UI increment.
