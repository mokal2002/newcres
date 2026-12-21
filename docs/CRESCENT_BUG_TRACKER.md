# Crescent — QA Bug Tracker

**Last Updated**: 2026-12-21  
**All Discovered Bugs Resolved & Verified**: 4 / 4 Fixed

---

| ID | Severity | Component / Route | Description & Root Cause | Fix Applied | Verification |
|---|---|---|---|---|---|
| `BUG-001` | High (Concurrency) | `POST /api/bookings` ([route.ts](file:///c:/Users/Swapnil%20Mokal/Pictures/ConvertPHPSite/truelysell-modern/src/app/api/bookings/route.ts)) | Two simultaneous requests for the exact same `(serviceId, startDate, timeSlot)` both passed `findFirst` before either `create` committed, returning `201, 201` instead of `201, 409`. | Wrapped collision check + `booking.create` inside `prisma.$transaction` with `pg_advisory_xact_lock(hashtext(conflictKey))` and returned `409` on `SLOT_CONFLICT`. | Verified in `scripts/qa-full-suite.mjs` (`201, 409`). |
| `BUG-002` | Medium (Workflow) | `PATCH /api/bookings/[id]` ([route.ts](file:///c:/Users/Swapnil%20Mokal/Pictures/ConvertPHPSite/truelysell-modern/src/app/api/bookings/%5Bid%5D/route.ts)) | Sending `status: "APPROVED"` on an unpaid booking saved `APPROVED` literally instead of transitioning to `PAY_TO_CONFIRM`. | Normalized `APPROVED` -> `PAY_TO_CONFIRM` when `paymentStatus !== "PAID"`. | Verified in `scripts/qa-full-suite.mjs` (`PAY_TO_CONFIRM`). |
| `BUG-003` | Critical (Financial Concurrency) | `PATCH /api/admin/refunds` ([route.ts](file:///c:/Users/Swapnil%20Mokal/Pictures/ConvertPHPSite/truelysell-modern/src/app/api/admin/refunds/route.ts)) | Two concurrent `PROCESSED` requests on the same `RefundRequest` both passed the pre-transaction check and double-credited `User.walletBalance`. | Replaced pre-check with atomic `tx.refundRequest.updateMany({ where: { id, status: { notIn: ["PROCESSED", "REJECTED"] } } })` inside `prisma.$transaction`, returning `409` when `count === 0`. | Verified in `scripts/qa-full-suite.mjs` (`200, 409`). |
| `BUG-004` | High (Financial Concurrency) | `PATCH /api/admin/finance` ([route.ts](file:///c:/Users/Swapnil%20Mokal/Pictures/ConvertPHPSite/truelysell-modern/src/app/api/admin/finance/route.ts)) | Concurrent `PAID`/`REJECTED` updates on the same `Payout` lacked an atomic `status: "PENDING"` claim inside `$transaction`. | Added `tx.payout.updateMany({ where: { id: payoutId, status: "PENDING" } })` guard inside `$transaction`, returning `409` if already processed. | Verified via TypeScript/build & E2E payout suite. |
