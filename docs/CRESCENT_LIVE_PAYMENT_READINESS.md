# Crescent — Live Payment Readiness & Sandbox Verification Report

**Date**: 2026-12-21  
**Baseline**: Commit `8b1a053` + Currency Validation & E2E Lifecycle Hardening

---

## 1. Integration Readiness Classification

| Integration / Capability | Classification | Evidence & Notes |
|---|---|---|
| **Internal `SandboxGateway` & `PaymentService` Lifecycle** | **Fully verified in sandbox** | Full 7-step lifecycle verified against PostgreSQL: Customer books -> Sandbox payment -> Booking `PAID` -> Provider sees booking -> Commission `10%/90%` (`£12`/`£108`) -> Admin Refund `PROCESSED` + Wallet Ledger credit -> Admin Transaction History reflects `REFUNDED`. Strictly disabled in `NODE_ENV=production` (`503`). |
| **Currency Validation & Mismatch Prevention** | **Fully verified in sandbox** | `PaymentGateway.getSupportedCurrencies()` enforced in `PaymentService.initiateCheckout` (`400` on `GBP` for domestic `INR` Razorpay) and `verifyAndConfirmPayment` (`409` on currency/amount mismatch). |
| **Stripe Checkout, Webhooks & Refunds (`StripeGateway`)** | **Implemented but not externally verified** / **Configuration required** | Webhook signatures (`stripe-signature`), failed/refunded event mapping, and `webhookEventId` idempotency verified via Stripe SDK test helpers. Live external Stripe test-mode API calls require `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` in `.env` (currently unset). |
| **Razorpay Orders, Verification, Webhooks & Refunds (`RazorpayGateway`)** | **Implemented but not externally verified** / **Configuration required** | Order creation, HMAC-SHA256 payment/webhook signatures, capture status, and refunds verified against mocked `fetch` HTTP responses. Live external Razorpay test-mode calls require `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in `.env` (currently unset). |
| **Automatic Multi-Currency FX Conversion** | **Not implemented** | Intentionally omitted (requires explicit business requirement). Configure `DEFAULT_CURRENCY` (`GBP` or `INR`) to match the selected gateway's settlement currency. |
| **Embedded Razorpay `checkout.js` Modal** | **Not implemented** | `/api/payments/checkout` returns normalized `clientPayload` (`orderId`, `amountSubunits`, `currency`, `keyId`); frontend `bookings-panel.tsx` remains provider-independent without third-party checkout scripts. |

---

## 2. Currency Audit Summary
- **Gateway Currency Enforcement**:
  - `StripeGateway`: supports `["GBP", "USD", "EUR", "INR"]`.
  - `RazorpayGateway`: defaults to `["INR"]` (extensible via `RAZORPAY_SUPPORTED_CURRENCIES` if international payments are enabled).
  - `SandboxGateway`: supports `["GBP", "INR", "USD", "EUR"]` in non-production only.
- **Database Consistency**: `Payment.currency` is captured at `initiateCheckout` from `DEFAULT_CURRENCY` and preserved across `markPaymentSucceeded`, `verifyAndConfirmPayment`, and `refundBookingPayment`.

---

## 3. Regression Test Results (Post-Final Edit)
- `npx tsc --noEmit` & `npm run build`: **PASS** (0 errors, 53 routes compiled)
- `e2e-test.mjs`: **38 / 38 PASS**
- `scripts/qa-payment-audit-tests.ts`: **15 / 15 PASS** (includes currency mismatch rejection + 7-step E2E lifecycle)
- `scripts/qa-payment-gateway-tests.mjs`: **11 / 11 PASS**
- `scripts/qa-full-suite.mjs`: **23 / 23 PASS**
- `npx playwright test`: **14 / 14 PASS**
