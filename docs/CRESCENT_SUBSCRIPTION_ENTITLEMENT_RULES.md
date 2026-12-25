# Crescent Subscription Entitlement Rules

**Phase:** E2  
**Date:** 2026-12-26

## Entitlement Evaluation (`src/lib/entitlements.ts`)
- **Models Used:** Existing `MembershipPlan`, `ProviderSubscription`, and `MembershipTransaction`.
- **Active Subscription Selection:** `status === "ACTIVE"`, `startsAt <= now`, `endsAt > now`, and `plan.isActive === true`.
- **Slot Counting & Concurrency Safety:**
  - Counts all non-archived services (`status: { not: "ARCHIVED" }`, including `DRAFT` and `PUBLISHED`).
  - Wrapped in `prisma.$transaction` with `pg_advisory_xact_lock(hashtext('provider_services:' + providerId))` so concurrent requests cannot exceed `MembershipPlan.maxServices`.
  - Archiving (`status: "ARCHIVED"`) releases a slot; restoring an archived service re-checks the limit; editing an existing non-archived service does not consume an extra slot.
- **Expiry, Future Start & Downgrades:**
  - Expired or future-dated subscriptions block new service creation and publishing (`403`, `SUBSCRIPTION_INACTIVE`), while preserving existing services and historical bookings.
- **Legacy Providers Without Subscriptions (`REQUIRES OWNER APPROVAL`):**
  - Providers with **0** `ProviderSubscription` records are currently permitted to create/publish services (once verified) until the owner activates mandatory subscription gating. No free tier or plan pricing was invented.
