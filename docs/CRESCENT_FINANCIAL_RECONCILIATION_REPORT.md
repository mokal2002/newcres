# Crescent Financial Reconciliation Report

**Phase:** E2  
**Date:** 2026-12-26

## 1. Commission Configuration & Integrity
- **Default Rate:** Preserved at **`10%`** (`PlatformSetting` key `commissionRate` fallback).
- **Validation:** `PUT /api/admin/settings` rejects invalid `commissionRate` values (`< 0` or `> 100` or non-finite) with `400`.
- **Immutable Snapshots:** `Booking.platformFee` and `Booking.providerEarnings` are locked at booking creation and unaffected by later `commissionRate` changes.
- **Duplicate Prevention:** `Commission` uses `upsert` keyed by `bookingId` (`@unique`), preventing duplicate commissions on replayed verification calls.

## 2. Payout & Refund Reconciliation
- **Payout Safety (`POST /api/payouts`, `PATCH /api/payouts`):** Advisory transaction lock (`payout:${userId}`) prevents concurrent double-withdrawals; rejected payouts unlink `payoutId: null` to restore balance; no minimum payout threshold was invented (`REQUIRES OWNER APPROVAL`).
- **Post-Payout Refund Visibility (`GET /api/admin/refunds`):**
  - Refunds do **not** delete historical `Commission` or `Payout` records and do **not** automatically debit negative wallet balances without owner-approved clawback rules (`REQUIRES OWNER APPROVAL`).
  - `GET /api/admin/refunds` now flags `postPayoutReconciliationRequired: true` (and `linkedPayoutId`) whenever a `PROCESSED` refund belongs to a booking whose `Commission` was already linked to a `Payout`, giving Admins clear visibility for manual reconciliation.
