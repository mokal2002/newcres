# Crescent Payment, Email & SMS Readiness

**Phase:** D — Real-World Pilot Preparation  
**Date:** 2026-12-26

---

## 1. Payment Gateway Readiness (India — Razorpay & Sandbox)

### Architecture Status
- **Provider-Independent Layer:** `PaymentGateway` interface (`src/lib/payments/types.ts`), `PaymentService` (`src/lib/payments/payment-service.ts`), and gateway registry (`src/lib/payments/registry.ts`).
- **Gateways Implemented:**
  - `SandboxGateway` (`src/lib/payments/gateways/sandbox-gateway.ts`) — **VERIFIED** in development and CI; intentionally returns `503` in `NODE_ENV=production` to prevent simulated payments in production.
  - `RazorpayGateway` (`src/lib/payments/gateways/razorpay-gateway.ts`) — **IMPLEMENTED / CONFIG BLOCKED** (supports `INR`, `UPI`/`CARD`/`NETBANKING`/`WALLET`, server-side order creation, HMAC-SHA256 checkout & webhook signature verification, duplicate webhook prevention, and refunds).
  - `StripeGateway` (`src/lib/payments/gateways/stripe-gateway.ts`) — **IMPLEMENTED / CONFIG BLOCKED** (for international/card fallback if enabled).

### Currency & Financial Integrity
- All bookings, payments, commissions, refunds, and payouts store explicit `currency` (default `INR`) and prevent cross-currency mismatches.
- Refunds always execute against the transaction's original gateway (`Payment.gateway`), even if `PAYMENT_GATEWAY` is switched later.

### Razorpay Merchant Activation Checklist (Owner Action Required)
Set these server-only environment variables (never `NEXT_PUBLIC_*`, never committed to Git):
- `PAYMENT_GATEWAY=razorpay`
- `RAZORPAY_KEY_ID=` (Live/Test Key ID from Razorpay Dashboard)
- `RAZORPAY_KEY_SECRET=` (Key Secret)
- `RAZORPAY_WEBHOOK_SECRET=` (Webhook Secret configured for `POST /api/payments/webhook/razorpay`)
- `DEFAULT_CURRENCY=INR`

---

## 2. Email (SMTP / Nodemailer) Readiness

### Current Implementation (`src/lib/email.ts` + `NotificationOutbox`)
- **Status:** **BLOCKED (SMTP Credentials Not Configured)** — When `SMTP_HOST`, `SMTP_USER`, and `SMTP_PASS` are absent (`env.isSmtpConfigured === false`), `sendEmail()` operates in sandbox mode (`{ delivered: false, mode: "sandbox" }`) without failing booking/payout transactions.
- **Templates & Events Covered:** Password reset (SHA-256 hashed, 30-min default TTL `RESET_TOKEN_TTL_MINUTES`), booking confirmation/updates, payout disbursement, contact inquiry, and newsletter confirmation.
- **Async Reliability:** In-app notifications and outbox events use PostgreSQL `NotificationOutbox` with `SKIP LOCKED` claiming and exponential backoff retries via `scripts/notification-worker.ts`.

### SMTP Activation & Verification Procedure (Owner Action Required)
1. Configure server environment variables:
   - `SMTP_HOST=`
   - `SMTP_PORT=587` (or `465` for implicit TLS)
   - `SMTP_USER=`
   - `SMTP_PASS=`
   - `EMAIL_FROM=Crescent <no-reply@yourdomain.com>`
2. Verify SPF/DKIM/DMARC records for the sending domain.
3. Trigger a password reset (`POST /api/auth/forgot-password`) to a controlled test inbox and confirm delivery, rendering, and link expiry.

---

## 3. SMS & Phone OTP Readiness

- **Current Implementation:** `SmsTemplate` model (`prisma/schema.prisma`) and `/admin/sms-templates` admin UI exist for managing template copy. **No external SMS provider (e.g., Twilio, MSG91) is integrated or configured (`NOT IMPLEMENTED / BLOCKED`).**
- **Pilot Recommendation:** Keep email + password registration active as currently implemented. Do **not** enable mandatory phone OTP gating until an Indian DLT-registered SMS provider is approved, configured, and tested.
