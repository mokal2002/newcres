# Crescent — Financial Data Retention & Referential Integrity Policy

**Updated:** 2026-12-23  
**Schema Baseline:** `0001_retention_scheduling_currency`

---

## 1. Core Principle

Financial, booking, commission, payout, refund, wallet-ledger, and audit records are **immutable business history**. Ordinary user actions, provider offboarding, service removal, or account deletion requests must **never** cascade-delete historical transactions.

---

## 2. Relationship-by-Relationship Retention Matrix

| Model / Foreign Key | `onDelete` Action | Rationale & Operational Behavior |
|---|---|---|
| `Booking.service` | `Restrict` | Services with any bookings cannot be hard-deleted; `DELETE /api/services/[id]` and `DELETE /api/admin/services/[id]` automatically archive (`status = ARCHIVED`) instead. |
| `Booking.customer` | `Restrict` | Customers with bookings cannot be hard-deleted; account deletion sets `User.isActive = false` (preserving booking & payment history). |
| `Booking.provider` | `Restrict` | Providers with bookings cannot be hard-deleted; deactivated via `User.isActive = false`. |
| `Booking.staff` | `SetNull` | Optional assigned staff reference; if an unbooked staff member is removed, `staffId` becomes `NULL`. Staff with completed/cancelled bookings are soft-archived (`isActive = false`) in `DELETE /api/staff`. |
| `Service.provider` | `Restrict` | Prevents orphaned services or accidental cascade loss of service history when deleting a provider user. |
| `StaffMember.user` | `SetNull` (`@unique`) | Formal 1-to-1 relation to `User`; deleting a user unlinks without deleting provider staff records, while `DELETE /api/staff` deactivates the linked `User` (`isActive = false`, `employerId = null`). |
| `Payment.booking` / `Payment.user` | `Restrict` | Payment records and gateway references (`gatewayOrderId`, `gatewayPaymentId`, `webhookEventId`) are permanently retained. |
| `Commission.booking` / `Commission.provider` | `Restrict` | Commission fee & net-earnings records cannot be cascade-deleted. |
| `Commission.payout` | `SetNull` | Optional payout batch reference (`payoutId`). |
| `Payout.provider` | `Restrict` | Provider payout disbursements remain auditable permanently. |
| `RefundRequest.booking` / `RefundRequest.user` | `Restrict` | Formal foreign key to `Booking` ensures every refund maps to a valid booking and cannot be orphaned or deleted. |
| `WalletLedger.user` | `Restrict` | Immutable wallet credit/debit/refund ledger entries. |
| `AuditLog.admin` | `Restrict` | Privileged admin/super-admin action trail cannot be erased by deleting an admin account. |
| `MembershipTransaction.subscription` | `Restrict` | Subscription billing history preserved. |
| `Favorite`, `Notification`, `Message`, `Conversation`, `VerificationRequest`, `AccountDeletionRequest`, `BlogComment`, `State`, `City` | `Cascade` | Ephemeral user preferences, alerts, and hierarchical lookup/comment data with no standalone financial accounting impact. |

---

## 3. Account Deletion & Soft Deactivation

- Submitting `/api/account/deletion-request` and approving it in `/api/admin/deletion-requests` sets `User.isActive = false`, blocking login and session validation (`getSessionUser()` rejects inactive users) while preserving all `Booking`, `Payment`, `Commission`, `WalletLedger`, and `AuditLog` rows.
- Booking price snapshots (`currency`, `unitPrice`, `totalPrice`, `platformFee`, `providerEarnings`) are stored on `Booking` at creation time so subsequent service price changes or `DEFAULT_CURRENCY` changes never alter historical records.
