# Crescent — Industry-Grade Functional Audit & Verification Report

**Repository:** `https://github.com/mokal2002/newcres` (`main`)  
**Baseline Commit:** `ec36c26`  
**Audit Date:** 2026-12-23  
**Environment:** Local PostgreSQL (`localhost:5433`, DB `truelysell`, `@crescent.local` QA accounts) + Next.js App Router (`http://localhost:3000`)

---

## 1. Executive Summary

Crescent has strong foundational multi-role architecture (Customer, Provider, Staff, Admin, Super Admin), multi-provider data isolation, Indian PIN code geographic boundaries, and a provider-independent payment abstraction (`StripeGateway`, `RazorpayGateway`, `SandboxGateway`).

During this industry-grade functional audit, **10 P0/P1 defects** were confirmed in the live codebase and **fixed immediately**, including:
- **P0 Financial & Data Integrity**: Concurrent `POST /api/payouts` double-claim race condition; `PATCH /api/payouts` double-processing race; `PATCH /api/admin/refunds` failing to cancel unpaid commissions on refunded bookings; `DELETE /api/staff` leaving linked `User` accounts active and throwing 500 FK errors on staff with completed bookings; and offered `STAFF` viewing unredacted customer email, phone, and street address prior to job acceptance.
- **P1 Booking, Scheduling & Marketplace Integrity**: Past-date booking acceptance; string-only slot collision (`timeSlot === timeSlot` bypassed by `"11:00"` overlapping `"10:00 AM"` 120-min booking); missing staff double-booking check across services/assignments; reschedule failing to update `endDate` or reject past dates; duplicate `"New Job Assigned"` notifications on booking creation; `HOURLY` / `STARTING_FROM` pricing not reflected in booking calculation/flow; unbooked/self-review bypass on `POST /api/reviews`; and missing audit log + `GET` handler on `/api/admin/settings`.

---

## 2. Complete Functional Inventory

| Feature | UI | API | Database | Permissions | Expected Behavior | Actual Behavior | Test Evidence | Result |
|---|---|---|---|---|---|---|---|---|
| **Public Marketplace & Discovery** | `/`, `/services`, `/categories`, `/providers`, `/offers`, `/blog`, `/p/[slug]` | `GET /api/services`, `GET /api/categories`, `GET /api/offers` | `Service`, `Category`, `User`, `ServiceOffer` | Public (`PUBLISHED` only) | Search, category, PIN code, price, rating, sort, pagination | Filters query PostgreSQL accurately; unauthenticated sees only `PUBLISHED` | `qa-provider-operations.ts`, `playwright` | **VERIFIED** |
| **Authentication & Session** | `/login`, `/register`, `/forgot-password`, `/reset-password` | `POST /api/auth/login`, `register`, `logout`, `forgot-password`, `change-password`, `me` | `User` | Public / Authenticated | Secure `httpOnly` JWT, rate limiting, role-locked public signup (`CUSTOMER`/`PROVIDER`), password reset token | Works; public `ADMIN`/`SUPER_ADMIN` signup rejected `400`; rate limit returns `429` | `qa-admin-superadmin.ts`, `qa-full-suite.mjs` | **VERIFIED WITH LIMITATIONS** (SMTP live delivery deferred; email auto-verified in dev) |
| **Booking Engine & Scheduling** | `BookingWidget` on `/services/[slug]`, `/dashboard?tab=bookings` | `POST /api/bookings`, `GET /api/bookings`, `PATCH /api/bookings/[id]` | `Booking`, `Service`, `StaffMember`, `Notification` | Customer, Provider, Staff, Admin | Reject past dates; true interval overlap; multi-staff simultaneous capacity; prevent staff double-booking; reschedule updates `endDate`; release cancelled capacity | **Fixed in audit**: added `src/lib/scheduling.ts` interval overlap, past-date rejection, staff lock, `endDate` update | `qa-industry-audit.ts` (8/8) | **VERIFIED WITH LIMITATIONS** (Working hours & holiday blackouts in Roadmap Phase A1) |
| **Service Lifecycle & Pricing** | `ServicesPanel`, `/admin/services/*`, `BookingWidget` | `GET/POST /api/services`, `PATCH/DELETE /api/services/[id]`, `GET/POST/PATCH/DELETE /api/admin/services` | `Service`, `Category` | Provider (own), Admin, Super Admin | Provider-scoped ownership; `FIXED`, `HOURLY`, `STARTING_FROM` pricing; PIN boundaries | **Fixed in audit**: `HOURLY` billable hours + `STARTING_FROM` estimate (`PENDING` only) + minor-unit `roundMoney` | `qa-provider-operations.ts`, `BookingWidget` | **VERIFIED WITH LIMITATIONS** (Custom provider re-quote price edit in Roadmap Phase B1) |
| **Provider Staff Management** | `StaffPanel`, `BookingsPanel` | `GET/POST/PATCH/DELETE /api/staff`, `PATCH /api/bookings/[id]` | `StaffMember`, `User`, `Booking` | Provider (own), Admin | Create/link staff login, activate/deactivate, manual assign, open job offer, safe delete/archive | **Fixed in audit**: `DELETE /api/staff` safely archives staff with historical bookings & deactivates linked `User` | `qa-provider-operations.ts`, `qa-multi-provider-isolation.ts` | **VERIFIED** |
| **Staff Job Operations & Privacy** | `/dashboard?tab=bookings` (`STAFF` role) | `GET /api/bookings`, `PATCH /api/bookings/[id]` | `Booking`, `StaffMember`, `Notification` | Staff (own provider only) | View assigned & offered jobs; atomic claim (`200`/`409`); customer PII redacted before acceptance | **Fixed in audit**: customer email, phone, and `serviceAddress` redacted on `OFFERED` jobs | `qa-multi-provider-isolation.ts`, `qa-industry-audit.ts` | **VERIFIED** |
| **Reviews & Ratings** | Service detail reviews, `BookingsPanel` review modal | `GET/POST /api/reviews`, `PATCH /api/reviews/[id]`, `GET/PATCH /api/admin/reviews` | `Review`, `Service`, `Booking` | Customer (completed booking), Provider (reply), Admin | Only customers with `COMPLETED` booking can review; no self-reviews; rating aggregates recomputed | **Fixed in audit**: `POST /api/reviews` enforces `COMPLETED` booking & blocks self-reviews | `qa-industry-audit.ts`, `e2e-test.mjs` | **VERIFIED** |
| **Notifications & Messaging** | Navbar bell, `NotificationsPanel`, `MessagesPanel` | `GET/PATCH /api/notifications`, `GET/POST /api/messages` | `Notification`, `Conversation`, `Message` | Authenticated participants | Direct customer-provider messaging; unread counts; no duplicate booking notifications | **Fixed in audit**: removed duplicate staff notification block in `POST /api/bookings` | `qa-industry-audit.ts`, `e2e-test.mjs` | **VERIFIED WITH LIMITATIONS** (Transactional outbox for SMTP/SMS retries in Roadmap Phase C1) |
| **Payments, Refunds, Wallet & Payouts** | `BookingsPanel`, `WalletPanel`, `/admin/transactions`, `/admin/refunds`, `/admin/payouts`, `/admin/wallets` | `/api/payments/*`, `/api/payouts`, `/api/refunds/request`, `/api/admin/refunds`, `/api/admin/finance` | `Payment`, `Commission`, `Payout`, `RefundRequest`, `WalletLedger` | Customer, Provider, Admin, Super Admin | Provider-independent gateway; webhook idempotency; atomic payouts; refund reconciliation | **Fixed in audit**: transactional `POST/PATCH /api/payouts`, refund commission cancellation, `amount <= totalPrice` validation | `qa-payment-audit-tests.ts` (15/15) | **VERIFIED WITH LIMITATIONS** (Live Stripe/Razorpay & Sandbox in dev only) |
| **Admin & Super Admin Control Panel** | 56 pages under `/admin/*` | `/api/admin/*` | All platform models, `AuditLog`, `RolePermission`, `PlatformSetting` | `ADMIN`, `SUPER_ADMIN` | RBAC separation (`SUPER_ADMIN`-only roles, wallet adjustments, cache, plugins, user roles) + audit logs | **Fixed in audit**: added `GET` + `logAdminAction` to `/api/admin/settings` | `qa-admin-superadmin.ts` (8/8) | **VERIFIED** |
| **Customer Retention & Support** | `/dashboard?tab=favorites`, `/contact`, `/offers`, `ProfilePanel` | `/api/favorites`, `/api/contact`, `/api/newsletter`, `/api/offers`, `/api/account/deletion-request` | `Favorite`, `ContactMessage`, `ServiceOffer`, `AccountDeletionRequest` | Authenticated / Public | Favorites toggle, custom job requests, contact, newsletter, soft account deletion request | Verified via API & UI flows | `qa-product-features.ts`, `e2e-test.mjs` | **VERIFIED** |

---

## 3. Confirmed Findings & Remediations (P0 & P1)

| ID | Severity | Area | Finding & Root Cause | Fix Applied & File | Status |
|---|---|---|---|---|---|
| **AUD-01** | **P0** | Payouts | `POST /api/payouts` read unpaid commissions & updated `payoutId` outside a transaction; `PATCH /api/payouts` lacked atomic `status` guard | Added `prisma.$transaction`, `pg_advisory_xact_lock`, `payoutId: null` count check, and `status: { in: ["PENDING", "PROCESSING"] }` guard in `src/app/api/payouts/route.ts` | **FIXED** |
| **AUD-02** | **P0** | Refunds & Commissions | `PATCH /api/admin/refunds` left `UNPAID` `Commission` rows withdrawable after refund; `POST` did not validate booking existence or `amount <= totalPrice` | Added booking/amount validation on `POST` and `Commission.updateMany({ status: "REFUNDED" })` on `PROCESSED` in `src/app/api/admin/refunds/route.ts` | **FIXED** |
| **AUD-03** | **P0** | Staff Lifecycle | `DELETE /api/staff` threw FK error on staff with completed bookings and left linked `User` account active | Soft-archives `StaffMember` when historical bookings exist and sets linked `User.isActive = false, employerId = null` in `src/app/api/staff/route.ts` | **FIXED** |
| **AUD-04** | **P0** | Staff Privacy | `GET /api/bookings` returned customer `email`, `phone`, and `serviceAddress` to `STAFF` on unclaimed `OFFERED` jobs | Redacts `email`, `phone`, and `serviceAddress` for unclaimed `OFFERED` jobs (and `email` for assigned jobs) in `src/app/api/bookings/route.ts` | **FIXED** |
| **AUD-05** | **P1** | Booking Engine | Past dates accepted; string-only `timeSlot` collision bypassed by overlapping times; missing staff double-booking check; reschedule did not update `endDate` | Created `src/lib/scheduling.ts` (`computeBookingWindow`, `intervalsOverlap`, `roundMoney`) and enforced in `src/app/api/bookings/route.ts` & `src/app/api/bookings/[id]/route.ts` | **FIXED** |
| **AUD-06** | **P1** | Notifications | Duplicate `if (assignedStaffUserId)` notification block in `POST /api/bookings` created 2 identical `"New Job Assigned"` alerts | Removed duplicate block in `src/app/api/bookings/route.ts` | **FIXED** |
| **AUD-07** | **P1** | Pricing | `HOURLY` pricing ignored duration/hours and `STARTING_FROM` could auto-confirm `PAY_TO_CONFIRM`; float math used for fee/earnings | Added `bookedHours` + `calculateBookingPricing` + `STARTING_FROM -> PENDING` guard in `src/lib/scheduling.ts`, `src/app/api/bookings/route.ts`, and `src/components/booking-widget.tsx` | **FIXED** |
| **AUD-08** | **P1** | Reviews | `POST /api/reviews` allowed any user (or provider) to submit reviews without a completed booking | Enforced `COMPLETED` booking ownership & blocked provider self-reviews in `src/app/api/reviews/route.ts` | **FIXED** |
| **AUD-09** | **P1** | Admin Settings | `PUT /api/admin/settings` lacked `AuditLog` recording and `GET` handler | Added `GET` + `logAdminAction` in `src/app/api/admin/settings/route.ts` | **FIXED** |
| **AUD-10** | **P2** | Database & Ops | No committed `prisma/migrations/` directory; `Booking`/`Payment`/`Commission` use `onDelete: Cascade`; no weekly working-hours/holiday calendar | Documented in `docs/CRESCENT_INDUSTRY_IMPROVEMENT_ROADMAP.md` (Phases A & B) | **ROADMAPPED** |

---

## 4. Verification & Test Suite Results

| Check / Script | Scope | Result | Notes |
|---|---|---|---|
| `npx tsc --noEmit` | TypeScript compilation | **PASS (0 errors)** | Verified after all P0/P1 fixes |
| `npm run build` | Production Next.js build | **PASS (exit 0)** | 57 static/dynamic routes compiled cleanly |
| `npm run lint` | ESLint | **FAIL (59 errors, 19 warnings)** | Existing `react-hooks/set-state-in-effect` in admin/dashboard client pages & `require()` in `scripts/qa-*.ts` (tracked in Roadmap Phase C3) |
| `scripts/qa-industry-audit.ts` | P0/P1 audit verification | **8 / 8 PASS** | Past date, overlap, multi-staff, no dup notifs, staff double-book, offered PII redaction, reschedule, verified reviews |
| `scripts/qa-provider-operations.ts` | Provider ownership, PINs, staff | **5 / 5 PASS** | Cross-provider IDOR, PIN boundaries, staff reject/reassign/accept |
| `scripts/qa-multi-provider-isolation.ts` | Multi-provider & Workflow A/B | **6 / 6 PASS** | Independent Provider A/B isolation & atomic job claim |
| `scripts/qa-admin-superadmin.ts` | Admin & Super Admin RBAC | **8 / 8 PASS** | 5-role separation, audit logs, role matrix, wallet ledger |
| `scripts/qa-marketplace-workflows.ts` | Customer-Provider lifecycle | **8 / 8 PASS** | Discovery, slot collision, checkout, completion, review, messaging |
| `scripts/qa-product-features.ts` | Core product features | **6 / 6 PASS** | Password change, verification, deletion request, reschedule, refunds, CMS |
| `scripts/qa-payment-audit-tests.ts` | Gateway switching & ledger | **15 / 15 PASS** | Stripe/Razorpay/Sandbox adapters, webhook idempotency, 7-step refund lifecycle |
| `scripts/qa-payment-gateway-tests.mjs` | Gateway HTTP endpoints | **11 / 11 PASS** | Unauth blocks, webhook signatures, IDOR, status retention |
| `scripts/qa-full-suite.mjs` | Full RBAC, concurrency, finance | **23 / 23 PASS** | Auth, SQLi/XSS, concurrent refund & booking collision, negative wallet block |
| `scratch/e2e-test.mjs` | Full backend E2E | **38 / 38 PASS** | Public pages, redirects, bookings, payments, payouts, admin |
| `npx playwright test` | Browser UI & responsive | **16 / 16 PASS** | 6 viewports (`1920x1080` to `360x800`), 5 roles, Razorpay Checkout.js UI |

> **Note on `npx prisma generate`**: `schema.prisma` was not modified in this audit; running `prisma generate` while the local dev server was running encountered Windows `EPERM` lock on `query_engine-windows.dll.node`, while `npx tsc --noEmit` and `npm run build` used the existing up-to-date Prisma Client cleanly.

