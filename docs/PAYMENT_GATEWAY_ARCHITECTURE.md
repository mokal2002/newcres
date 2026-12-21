# Crescent — Provider-Independent Payment Gateway Architecture

**Last Updated**: 2026-12-21

---

## 1. Architecture Overview

Crescent decouples booking, wallet, commission, refund, and UI workflows from specific payment SDKs using a three-layer architecture:

1. **Common Gateway Interface** (`src/lib/payments/types.ts`):
   - Defines `PaymentGateway` with standardized operations:
     - `createCheckout(input: CheckoutRequest): Promise<CheckoutResponse>`
     - `verifyPayment(input: VerifyPaymentInput): Promise<VerifyPaymentResult>`
     - `verifyWebhook(input: WebhookVerifyInput): Promise<WebhookEvent>`
     - `getPaymentStatus(externalOrderId: string): Promise<PaymentStatusResult>`
     - `refundPayment(input: RefundRequestInput): Promise<RefundResult>`
     - `getSupportedPaymentMethods(): string[]`
2. **Provider Adapters** (`src/lib/payments/gateways/`):
   - `StripeGateway` (`stripe-gateway.ts`): Stripe Checkout Sessions, PaymentIntents, Refunds, and `stripe-signature` webhook verification.
   - `RazorpayGateway` (`razorpay-gateway.ts`): Razorpay Orders API, HMAC-SHA256 payment signature + server-side `/v1/payments/{id}` verification, Refunds API, and `x-razorpay-signature` webhook verification.
   - `SandboxGateway` (`sandbox-gateway.ts`): Local development/test fallback (`NODE_ENV !== "production"` only).
3. **Central `PaymentService` & Registry** (`src/lib/payments/payment-service.ts`, `src/lib/payments/registry.ts`):
   - Selects the active gateway for **new** checkouts via `PAYMENT_GATEWAY`.
   - Stores `gateway`, `id` (internal transaction ID), `gatewayOrderId`, `gatewayPaymentId`, `refundStatus`, `refundedAmount`, and `webhookEventId` on the Prisma `Payment` model.
   - Always routes `verifyAndConfirmPayment()`, `getTransactionStatus()`, and `refundBookingPayment()` through **`payment.gateway`** (the transaction's original gateway), so switching `PAYMENT_GATEWAY` never alters or breaks existing transactions.
   - Performs idempotent webhook handling (`webhookEventId` unique check + atomic `prisma.$transaction` updates).

---

## 2. Environment Configuration

```env
PAYMENT_GATEWAY="stripe"   # stripe | razorpay | sandbox
DEFAULT_CURRENCY="GBP"     # GBP | INR | USD

# Stripe
STRIPE_SECRET_KEY=""
STRIPE_WEBHOOK_SECRET=""

# Razorpay
RAZORPAY_KEY_ID=""
RAZORPAY_KEY_SECRET=""
RAZORPAY_WEBHOOK_SECRET=""
```

- Secret keys are read exclusively on the server and are never exposed to client components.
- In `NODE_ENV=production`, if the configured gateway lacks credentials, `PaymentService` returns `503` rather than simulating a successful payment.

---

## 3. API Endpoints & Frontend Integration

- `POST /api/payments/checkout` — Calls `PaymentService.initiateCheckout(bookingId, user)` and returns normalized `{ checkoutUrl, clientPayload, transactionId, externalOrderId, gateway, status, mode }`.
- `POST /api/payments/verify` — Server-side verification via `PaymentService.verifyAndConfirmPayment`. Never marks a payment `PAID` solely from a frontend redirect.
- `GET /api/payments/status?transactionId=...` — Queries normalized transaction status.
- `POST /api/payments/webhook` & `POST /api/payments/webhook/[gateway]` — Signature-verified, idempotent webhook processing.

The frontend (`src/components/dashboard/bookings-panel.tsx`) consumes only the normalized response (`checkoutUrl` redirect or `status`) without any provider-specific SDK imports or branches.

---

## 4. How to Add Another Payment Gateway

1. Create `src/lib/payments/gateways/<provider>-gateway.ts` implementing `PaymentGateway` from `src/lib/payments/types.ts`.
2. Add the gateway name to `PaymentGatewayName` in `types.ts`.
3. Register the instance in `src/lib/payments/registry.ts` and `src/app/api/payments/webhook/[gateway]/route.ts`.
4. Add its environment variables to `.env.example`.

No changes are required in `Booking`, `Commission`, `Payout`, or UI components.

---

## 5. Testing Instructions & Current Limitations

Run the payment gateway test suites (requires dev server on `http://localhost:3000` and seeded QA accounts):
```bash
node scripts/qa-seed.mjs
node scripts/qa-payment-gateway-tests.mjs
npx tsx scripts/qa-payment-audit-tests.ts
```

### Latest Verified Test Results (2026-12-21)
- `npx tsc --noEmit` & `npm run build`: **PASS** (0 errors, 53 routes compiled)
- `scripts/qa-payment-gateway-tests.mjs`: **11 / 11 PASS**
- `scripts/qa-payment-audit-tests.ts`: **13 / 13 PASS** (includes mocked HTTP/SDK unit verification for Stripe & Razorpay, live PostgreSQL gateway retention, concurrent checkout serialization `200, 409`, and webhook idempotency)
- `e2e-test.mjs`: **38 / 38 PASS**
- `scripts/qa-full-suite.mjs`: **23 / 23 PASS**
- `npx playwright test`: **14 / 14 PASS**

### Current India-Specific & Live Limitations
- Live Stripe (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`) and live Razorpay (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`) credentials are **not** configured in local `.env`; therefore live external API round-trips to Stripe/Razorpay servers were not executed, and adapter tests used Stripe SDK test helpers and mocked `fetch` responses for Razorpay.
- For India (`INR`) settlements, `DEFAULT_CURRENCY="INR"` should be set alongside Razorpay credentials; multi-currency FX conversion between `GBP` and `INR` is not performed automatically.
- Frontend Razorpay Checkout modal script (`checkout.razorpay.com/v1/checkout.js`) is not bundled in `bookings-panel.tsx` so the UI remains 100% provider-independent; `clientPayload` is returned by `/api/payments/checkout` ready for any host checkout modal if needed.
