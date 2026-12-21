# Crescent — Payment Gateway Integration Audit

**Audit Date**: 2026-12-21  
**Target**: `PaymentGateway`, `StripeGateway`, `RazorpayGateway`, `SandboxGateway`, `PaymentService`, `/api/payments/*`, `/api/admin/refunds`

---

## 1. Implemented & Verified Features
- **Common Interface & Adapters**: `PaymentGateway` (`src/lib/payments/types.ts`) implemented by `StripeGateway`, `RazorpayGateway`, and `SandboxGateway` via `src/lib/payments/registry.ts`.
- **Central `PaymentService`** (`src/lib/payments/payment-service.ts`):
  - Serializes concurrent checkout attempts per `bookingId` using PostgreSQL `pg_advisory_xact_lock(hashtext('checkout:' || bookingId))` and atomic `booking.updateMany({ where: { paymentStatus: { not: "PAID" } } })`.
  - Records `gateway`, `id` (internal transaction ID), `gatewayOrderId`, `gatewayPaymentId`, `refundStatus`, `refundedAmount`, and `webhookEventId` on `Payment`.
  - Retains each transaction's original `payment.gateway` across `PAYMENT_GATEWAY` environment switches (`stripe -> razorpay` and `razorpay -> stripe`).
  - Enforces webhook idempotency via unique `webhookEventId`.
- **Production Guard**: `SandboxGateway.isConfigured()` returns `false` and `createCheckout`/`verifyWebhook` throw when `NODE_ENV=production`.

---

## 2. Automated Test Results
| Suite | Result | Scope & Honesty Note |
|---|---|---|
| `npx tsc --noEmit` & `npm run build` | **PASS** (0 errors, 53 routes) | Verified after final `PaymentService` concurrency fix. |
| `scripts/qa-payment-audit-tests.ts` | **13 / 13 PASS** | Real PostgreSQL gateway switching, concurrent checkout (`200, 409`, `PAID rows=1`, 10%/90% commission), duplicate `webhookEventId`, production `SandboxGateway` block, Stripe SDK webhook test signatures, and **mocked HTTP (`fetch`)** for Razorpay API calls. |
| `scripts/qa-payment-gateway-tests.mjs` | **11 / 11 PASS** | Live dev server `/api/payments/*` auth (`401`), IDOR (`404`), duplicate checkout (`400`), status retention (`gateway=sandbox`), Stripe & Razorpay signature checks. |
| `e2e-test.mjs` | **38 / 38 PASS** | Full marketplace E2E including sandbox checkout, commission, and payouts. |
| `scripts/qa-full-suite.mjs` | **23 / 23 PASS** | RBAC, IDOR, slot concurrency (`201, 409`), and refund concurrency (`200, 409`). |
| `npx playwright test` | **14 / 14 PASS** | 6 responsive viewports + Customer, Provider, Staff, Admin, `/admin` RBAC, Super Admin modules. |

---

## 3. Security Findings & Bug Fixed During Audit
- **Client Secret Scan**: `0` occurrences of `STRIPE_SECRET*`, `STRIPE_WEBHOOK*`, `RAZORPAY_KEY_SECRET`, or `RAZORPAY_WEBHOOK*` in `src/components/**/*.tsx`.
- **Client-Side Confirmation Guard**: No frontend component can mark a payment `PAID` independently; `/api/payments/verify` verifies server-side with `payment.gateway`, and `/api/payments/checkout` returns `503` in `NODE_ENV=production` when live credentials are unset.
- **Concurrent Checkout Race Found & Fixed**: Simultaneous `Promise.all` `POST /api/payments/checkout` requests previously created `2` `PAID` `Payment` rows. Fixed in `PaymentService.initiateCheckout` and `markPaymentSucceeded` via `pg_advisory_xact_lock` + atomic `booking.updateMany` guard — verified `200, 409` with `PAID rows=1`.

---

## 4. Provider-Specific Limitations & Remaining Configuration
- **Stripe**: `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` are unset in local `.env`; live Stripe Checkout & live Stripe CLI webhook delivery require test/live keys.
- **Razorpay**: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` are unset in local `.env`; Razorpay API calls were verified against mocked `fetch` responses rather than live Razorpay servers. Also, `bookings-panel.tsx` redirects `checkoutUrl` and does not embed Razorpay's external `checkout.js` modal script.
- **Multi-Currency**: No automatic FX conversion between `GBP` and `INR`; configure `DEFAULT_CURRENCY` to match the active gateway's settlement currency.
