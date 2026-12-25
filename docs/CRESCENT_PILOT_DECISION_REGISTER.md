# Crescent Phase E1 — Pilot Decision Register

**Repository:** `https://github.com/mokal2002/newcres`  
**Date:** 2026-12-26  
**Status:** **AWAITING OWNER / LEGAL / ACCOUNTANT APPROVAL**

All items below reflect the exact current behavior in code and require explicit owner approval before opening Crescent to real customers and providers.

| Decision | Current behavior | Required owner decision | Impact |
|---|---|---|---|
| **Platform commission** | Reads `PlatformSetting` (`commissionRate`), defaulting to `10%` if unset; deducted at booking creation | Confirm exact pilot commission % (and configure in `/admin`) | Provider net earnings & platform revenue |
| **Cancellation period** | Customers can cancel unpaid `PENDING`/`PAY_TO_CONFIRM` anytime; no time-cutoff enforced | Approve free-cancellation cutoff window (e.g., hours before slot) | Customer flexibility & provider slot protection |
| **Refund policy** | Customer requests full `totalPrice` on `PAID` bookings; Admin approves/rejects manually | Approve full vs partial refund rules & post-payout clawback policy | Customer payments & wallet/commission ledger |
| **No-show handling** | No automated no-show status, fee, or penalty exists | Define customer/provider no-show policy & dispute handling | Dispute resolution & payouts |
| **Rescheduling restrictions** | Allowed on active bookings subject to provider schedule & `minBookingNoticeMinutes` (default `60`m) | Confirm minimum notice & max reschedule count per booking | Provider calendar stability |
| **Provider approval & publishing** | Providers can publish services & accept bookings even while `isVerifiedProvider` is `false` | Decide whether KYC approval is mandatory before publishing services | Marketplace trust & onboarding speed |
| **Payout policy** | No minimum payout threshold; provider withdraws all unlinked `UNPAID` commissions; Admin marks `PAID` | Approve minimum payout amount & settlement schedule (e.g., T+3 / weekly) | Provider cashflow & ops workload |
| **Taxes & GST** | No GST/tax calculation or GST tax-invoice generation; displayed price = gross total | Accountant/legal review on GST registration, applicability, and invoicing | Pricing display & tax compliance |
| **Subscription pricing & enforcement** | `MembershipPlan` / `ProviderSubscription` admin CRUD exists; `maxServices` & expiry are not enforced | Decide whether pilot is commission-only or requires active subscription plans | Provider monetization & feature gating |
| **Live payment gateway (India)** | `RazorpayGateway` implemented (`INR`), `SandboxGateway` blocked in prod (`503`) | Approve Razorpay merchant onboarding & provide live/test keys | Live customer checkout |
| **Email & SMS activation** | SMTP runs in sandbox mode without `SMTP_*`; SMS gateway not integrated | Provide production `SMTP_*` credentials; confirm email-only auth for pilot | Transactional notifications & password reset |
| **Legal policies (`/terms`, `/privacy`)** | Draft policies in `CRESCENT_BUSINESS_POLICIES_DRAFT.md`; static `/terms` & `/privacy` pages | Legal counsel review & owner sign-off (plus decide if versioned acceptance is needed) | Legal & regulatory readiness |
