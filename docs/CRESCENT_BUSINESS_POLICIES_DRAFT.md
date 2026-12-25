# Crescent Marketplace Business Policies (DRAFT FOR OWNER REVIEW)

> [!IMPORTANT]
> **DRAFT DOCUMENT — NOT LEGALLY REVIEWED OR APPROVED.**  
> All policy terms, timelines, commission rates, and refund rules below are draft operational templates prepared for the Crescent project owner and legal counsel to review, customize, and approve before opening public registration.

---

## 1. Customer Policies (Draft)

### 1.1 Terms of Service (`/terms`)
- **Marketplace Role:** Crescent connects customers with independent local service providers. Providers are responsible for service quality, licensing, and on-site fulfillment.
- **Account Responsibilities:** Customers must provide accurate contact information, valid Indian service PIN codes, and safe site access for scheduled appointments.
- **Acceptable Use:** Fraudulent bookings, abusive behavior, or off-platform circumvention may result in account suspension.

### 1.2 Privacy Policy (`/privacy`)
- **Data Collected:** Account identity (`name`, `email`, `phone`), saved addresses (`CustomerAddress`), booking snapshots (`serviceAddress`, `servicePinCode`), and payment transaction references.
- **Security:** Passwords are hashed with `bcrypt`, sessions use revocable server-side `Session` records with HTTP-only JWT cookies, and card/UPI credentials are never stored by Crescent.

### 1.3 Booking, Rescheduling & Cancellation Policy (Draft)
- **Booking & Slot Confirmation:** Instant-book fixed/hourly services move to `PAY_TO_CONFIRM` upon creation; provider-approval or `STARTING_FROM` services start at `PENDING` until accepted by the provider.
- **Address Snapshot Rule:** Bookings lock the service address and PIN code at booking time (`serviceAddress`, `servicePinCode`, `addressSnapshot`). Editing or deleting a saved address later does not alter existing bookings.
- **Rescheduling:** Customers may reschedule eligible active bookings (`PENDING`, `PAY_TO_CONFIRM`, `PAID`, `CONFIRMED`) subject to provider working hours, holidays, buffer minutes, and minimum booking notice (`minBookingNoticeMinutes`, default 60 minutes in scheduling engine; configurable per provider).
- **Cancellation:** Customers may cancel unpaid `PENDING`/`PAY_TO_CONFIRM` bookings directly. Paid bookings require a refund request (`POST /api/refunds/request`) reviewed by an Administrator.

### 1.4 Refund & Dispute Policy (Draft) — *Requires Owner Approval*
- **Owner Decision Needed:** Define exact free-cancellation cutoff window (e.g., 12h / 24h before slot) and partial/no-show refund percentages before live launch.
- **Current System Behavior:** Customers submit a refund request (`PENDING`) on `PAID` bookings; Administrators approve/process refunds (`PROCESSED`) via `/admin/refunds`, triggering gateway refund + `WalletLedger` reconciliation.

---

## 2. Provider Policies (Draft)

### 2.1 Verification & Service Delivery Obligations
- Providers must submit accurate KYC/business verification documents (`ID_CARD`, `PASSPORT`, `BUSINESS_LICENSE`, or `INSURANCE`) and keep service areas (`servicePinCodes`), pricing, and weekly availability accurate.
- Providers must assign qualified staff (`serviceIds` compatibility) and ensure staff update job status (`IN_PROGRESS`, `COMPLETED`) accurately.

### 2.2 Platform Commission & Payouts — *Requires Owner Approval*
- **Configurable Setting:** Platform commission rate is stored in `PlatformSetting` (configurable by `ADMIN`/`SUPER_ADMIN` in `/admin`, not hardcoded in frontend).
- **Payouts:** Completed paid bookings credit `providerEarnings` (`Commission` ledger). Providers request payouts (`POST /api/payouts`) and Administrators disburse and mark them `PAID` (`PATCH /api/payouts`), locking commissions against double payout.
- **Owner Decision Needed:** Confirm pilot commission %, minimum payout threshold, and settlement cycle (e.g., T+3 / weekly).

---

## 3. Policy Versioning & Admin Settings Status

- **Current State:** `/terms` and `/privacy` render static informational pages; `PlatformSetting` stores configurable platform rules (`commissionRate`, etc.) with `AuditLog` tracking.
- **Future Enhancement (if required by legal counsel):** Add a `PolicyDocument` + `PolicyAcceptance` model to record explicit `policyType`, `version`, `effectiveDate`, `userId`, `userRole`, and `acceptedAt` timestamps at signup/checkout without retroactively altering existing bookings.
