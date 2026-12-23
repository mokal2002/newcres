# Crescent — Industry-Grade Improvement Roadmap

**Baseline Commit:** `ec36c26` (plus P0/P1 audit remediations)  
**Target:** Multi-provider Indian local service marketplace readiness

---

## Priority Overview

All **P0** (critical security, financial, data-loss) and **P1** (major booking, scheduling, ownership, workflow) defects confirmed during the functional audit have been resolved in the codebase. This roadmap organizes remaining **P2** (important functional improvements) and **P3** (usability & operational enhancements) into phased, testable releases with explicit acceptance criteria.

---

## Phase A — Scheduling & Workforce Operations (P2)

### A1. Provider & Staff Working Hours + Holiday Calendar
- **Business Requirement**: Providers and individual staff members must be able to define recurring weekly working hours (e.g. Mon–Sat 09:00–19:00), lunch/buffer gaps, and specific holiday/time-off dates.
- **Current Gap**: Scheduling validates time-range overlap, past dates, and staff double-booking, but does not yet enforce recurring business hours, buffer time between jobs, minimum advance notice, or holiday blackouts.
- **Acceptance Criteria**:
  1. Provider settings store weekly hours (`openingHours` JSON) + `bufferMinutes` + `minNoticeMinutes` + `maxAdvanceDays`.
  2. Staff records support optional `workingHours` and `StaffTimeOff` date ranges.
  3. `GET /api/services/[id]/availability` returns only genuinely available slots for a given date.
  4. `POST /api/bookings` and `PATCH /api/bookings/[id]` reject out-of-hours, holiday, or inside-buffer bookings with `400`/`409`.

### A2. Staff Skill / Service Capability Matrix
- **Business Requirement**: Providers offering multiple categories (e.g., Cleaning + Plumbing) should restrict which staff can be assigned or receive job offers per service/category.
- **Acceptance Criteria**:
  1. `StaffMember` supports `serviceIds` / `categoryIds` capability tags.
  2. Offered jobs (`staffOfferAction: "OFFER"`) notify only eligible active staff with matching capability.

---

## Phase B — Pricing, Quotations & Financial Ledger Hardening (P2)

### B1. `STARTING_FROM` Provider Quotation & Customer Approval Flow
- **Business Requirement**: For `STARTING_FROM` services, providers inspect scope and submit a binding custom quote before payment is unlocked.
- **Current State**: `STARTING_FROM` bookings now stay in `PENDING` (never auto-confirming `PAY_TO_CONFIRM`), but providers cannot yet edit `totalPrice` + `platformFee` + `providerEarnings` via a dedicated quote endpoint.
- **Acceptance Criteria**:
  1. `PATCH /api/bookings/[id]` supports `quotedPrice` (provider-only while `PENDING`), recalculating `platformFee` and `providerEarnings` atomically and transitioning to `PAY_TO_CONFIRM`.
  2. Booking stores `currency`, `unitPrice`, `discountAmount`, and `couponCode` snapshots on creation.

### B2. Coupon Redemption & Per-User Usage Tracking in Checkout
- **Business Requirement**: Customers can apply active admin-configured coupons during booking/checkout with server-side validation of `minBookingAmount`, `usageLimit`, `perUserLimit`, and date windows.
- **Acceptance Criteria**:
  1. `CouponRedemption` model tracks `(couponId, userId, bookingId)`.
  2. Discount is applied atomically inside booking creation using minor-unit arithmetic.

### B3. Immutable Financial & Deletion Retention Rules (Schema Migration)
- **Business Requirement**: Historical financial records (`Booking`, `Payment`, `Commission`, `WalletLedger`, `AuditLog`) must never cascade-delete when a `User` or `Service` is deleted.
- **Acceptance Criteria**:
  1. Replace `onDelete: Cascade` on `Booking`, `Payment`, `Commission`, `WalletLedger`, `AuditLog` with `onDelete: Restrict` (soft deactivation via `User.isActive = false` and `Service.status = ARCHIVED`).
  2. Add formal `@relation` from `RefundRequest.bookingId` to `Booking.id` and `StaffMember.userId` `@unique` relation to `User.id`.
  3. Commit formal Prisma migrations (`prisma/migrations/`) and switch deployment docs to `prisma migrate deploy`.

---

## Phase C — Reliability, Notifications & Observability (P2 / P3)

### C1. Transactional Notification Outbox & Email/SMS Retry Queue
- **Business Requirement**: Decouple in-app, SMTP email, and SMS delivery from request handlers with idempotency keys and exponential-backoff retries.
- **Acceptance Criteria**:
  1. `NotificationOutbox` table tracks `channel`, `recipient`, `idempotencyKey`, `status`, `attempts`, `lastError`.
  2. Failed SMTP/SMS deliveries retry safely without duplicating booking notifications.

### C2. Distributed Rate Limiting & Typed State Machines (P3)
- **Business Requirement**: Replace in-memory `Map` rate limiting (`src/lib/rate-limit.ts`) with Redis-backed rate limiting for multi-instance deployments, and replace remaining string status fields (`RefundRequest.status`, `VerificationRequest.status`, `staffAssignmentStatus`) with Prisma enums.
- **Acceptance Criteria**:
  1. Rate limits persist across server restarts and multiple Node workers.
  2. State transitions use a shared transition table across API routes.

### C3. Code Quality & React Hook Lint Cleanup (P3)
- **Business Requirement**: Resolve the 59 ESLint errors (`react-hooks/set-state-in-effect` in dashboard/admin client components and `require()` imports in `scripts/qa-*.ts`) so `npm run lint` passes with 0 errors in CI.
- **Acceptance Criteria**:
  1. `npm run lint` exits `0` with `0` errors.
