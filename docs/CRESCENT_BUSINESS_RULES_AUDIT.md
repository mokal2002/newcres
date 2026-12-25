# Crescent Phase E1 — Business Rules Audit

**Repository:** `https://github.com/mokal2002/newcres`  
**Baseline Commit:** `02e8eaf`  
**Date:** 2026-12-26  
**Scope:** Audit of implemented business rules across commissions, bookings, cancellations, refunds, payouts, provider onboarding, taxes/currency, subscriptions, and admin configuration.

---

## 1. Platform Commission

- **Source:** `src/app/api/bookings/route.ts` (L300–313), `src/lib/scheduling.ts` (`calculateBookingPricing`), `src/lib/payments/payment-service.ts` (L425–478).
- **Configuration:** Reads `PlatformSetting` (`key: "commissionRate"`), falling back to a hardcoded default of **`10` (%)** when unset (`?? 10`).
- **Calculation & Timing:** Calculated at booking creation (`platformFee = roundMoney((totalPrice * commissionRate) / 100)`, `providerEarnings = roundMoney(totalPrice - platformFee)`).
- **Ledger Recording:** Recorded as a `Commission` row (`status: "UNPAID"`) inside `PaymentService.verifyAndConfirmPayment()` once payment is verified.
- **Refund Impact:** When Admin marks a refund `PROCESSED` (`PATCH /api/admin/refunds`), any `Commission` with `status: "UNPAID"` and `payoutId: null` is marked `REFUNDED`. Commissions already claimed by a `Payout` (`payoutId !== null`) are **not** automatically clawed back.
- **Currency:** Inherits booking currency (default `INR`).

## 2. Booking Cancellation & Rescheduling

- **Source:** `src/app/api/bookings/[id]/route.ts`, `src/lib/scheduling.ts`.
- **Who Can Cancel:**
  - **Customer:** Can cancel their own booking (`status: "CANCELLED"`), UI restricts to `PENDING` / `PAY_TO_CONFIRM`; `PAID` bookings go through `POST /api/refunds/request`.
  - **Provider / Admin / Super Admin:** Can decline/cancel `PENDING` or active bookings.
- **Cancellation Time Limits & No-Show Rules:** **Not implemented / no cutoff window enforced** in `PATCH /api/bookings/[id]`.
- **Rescheduling:** Customers/Providers/Admins can reschedule non-completed, non-cancelled bookings via `PATCH /api/bookings/[id]` subject to `validateSchedulingRules()` (provider/staff `workingHours`, `holidayDates`, `bookingBufferMinutes`, `minBookingNoticeMinutes` default `60`, `maxAdvanceBookingDays` default `90`, and slot overlap locks).

## 3. Refund & Payout Policies

- **Refunds (`src/app/api/refunds/request/route.ts`, `src/app/api/admin/refunds/route.ts`):**
  - Customer-initiated refunds (`POST /api/refunds/request`) always request the **full `booking.totalPrice`** on `PAID` bookings (one active request per booking).
  - Admin-initiated refunds (`POST /api/admin/refunds`) accept a custom `amount` (supporting partial refunds manually).
  - Admin `PATCH /api/admin/refunds` (`APPROVED` / `REJECTED` / `PROCESSED`) uses atomic `updateMany`, optionally credits `User.walletBalance` + `WalletLedger`, sets booking `REFUNDED`/`CANCELLED`, and calls `PaymentService.refundBookingPayment()` against the original gateway.
- **Payouts (`src/app/api/payouts/route.ts`):**
  - **Minimum Payout Amount:** None (`amount <= 0` is the only check); withdraws all `UNPAID` unlinked `Commission` rows (`payoutId: null`) under `pg_advisory_xact_lock`.
  - **Processing:** Admin `PATCH /api/payouts` transitions `PENDING`/`PROCESSING` -> `PAID` (marks linked commissions `PAID`) or `REJECTED` (clears `payoutId: null` to restore available balance).

## 4. Provider Business Rules

- **Registration & Verification:** Providers register via `/register` (`role: "PROVIDER"`), upload private KYC docs (`folder=verifications`), and are reviewed by Admin (`APPROVED`, `RESUBMISSION_REQUIRED`, `REJECTED`).
- **Service Publishing (`src/app/api/services/route.ts`):** Currently, any active `PROVIDER` can create `DRAFT` or `PUBLISHED` services and receive bookings **without** requiring `isVerifiedProvider === true`.
- **Account Suspension:** Admin can deactivate any user (`isActive: false` via `/api/admin/users`), which revokes active sessions and blocks login.

## 5. Tax and Currency Review

- **Currency:** `DEFAULT_CURRENCY` defaults to `INR`. Bookings, payments, commissions, refunds, and payouts all store explicit `currency` and reject cross-currency mismatches.
- **Taxes / GST:** **No GST or tax calculation** exists in `calculateBookingPricing()`, and no GST tax-invoice generator exists. Displayed service prices are treated as final amounts. Accountant/legal review is required before enabling GST invoicing.

## 6. Subscription Business Rules

- **Source:** `prisma/schema.prisma` (`MembershipPlan`, `MembershipAddon`, `ProviderSubscription`, `MembershipTransaction`), `src/app/api/admin/memberships/route.ts`.
- **Current Behavior:** Admin can create/manage plans and assign/record subscriptions, **but `MembershipPlan.maxServices` and subscription expiry are NOT enforced** in `POST /api/services` or booking creation, and self-serve provider subscription checkout/auto-renewal is not implemented.

## 7. Admin Configuration Audit

- **Centralized Store:** `PlatformSetting` (`key` / `value` JSON) with `GET/PUT /api/admin/settings` and `AuditLog` (`UPDATE_PLATFORM_SETTINGS`).
- **Currently Configurable:** `commissionRate` (and CMS/locale/payout settings pages).
- **Hardcoded / Missing Controls:** Default fallback `10`% commission, cancellation cutoff window, minimum payout threshold, `requireVerifiedProviderToPublish` flag, and tax/GST rate.

## 8. Documentation Reconciliation

- Reviewed `README.md`, `DEPLOYMENT.md`, `CRESCENT_BUSINESS_POLICIES_DRAFT.md`, `CRESCENT_PILOT_OPERATIONS_GUIDE.md`, and `CRESCENT_PHASE_D_READINESS_REPORT.md`: all already use committed Prisma migrations (`npx prisma migrate deploy`), `qa-seed.mjs` with `QA_SEED_PASSWORD`, and `bootstrap-super-admin.mjs`, with no obsolete hardcoded demo passwords.
