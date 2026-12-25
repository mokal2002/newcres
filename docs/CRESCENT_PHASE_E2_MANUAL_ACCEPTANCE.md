# Crescent — Phase E2 Manual Browser Acceptance Report

**Repository:** `https://github.com/mokal2002/newcres`  
**Branch:** `main`  
**Baseline Commit:** `ef4f477`  
**Date:** 2026-12-26  
**Environment:** Local `next dev` (`PAYMENT_GATEWAY=sandbox`) + PostgreSQL 16 (`truelysell`, 8 migrations) + headless Chromium (separate `BrowserContext` per role).

---

## 1. Workflow Acceptance Results

| Workflow Area | Result | Verification Summary |
|---|---|---|
| **1. Provider Verification Lifecycle** | **PASS** | Unverified provider created & edited `DRAFT` service; direct API `PUBLISHED` bypass returned `403`; draft excluded from public `/services`; Admin requested resubmission (`RESUBMISSION_REQUIRED` + `reviewNotes`), provider saw feedback on reload, resubmitted, Admin approved (`APPROVED`), provider refreshed & published, service appeared in public discovery. |
| **2. Subscription Entitlements** | **PASS** | Active plan (`maxServices: 3`) allowed 2 services (`2/3 slots used (1 left)`); concurrent 3rd creation race yielded `[201, 403]`; limit banner `"You have reached your service limit for your current plan."` shown; archiving released slot for a new service; restoring archived service at `3/3` returned `403`; expired subscription returned `403`. |
| **3. Commission Configuration** | **PASS** | Default `10%` applied (`₹65` fee on `₹650` booking); duplicate payment verification yielded `[200, 200]` with exactly `1` `Commission` row; permanent commission setting left untouched. |
| **4. Refund & Payout Reconciliation** | **PASS** | Provider requested payout -> Admin marked `PAID` -> Customer requested refund -> Admin marked `PROCESSED`; `GET /api/admin/refunds` flagged `postPayoutReconciliationRequired: true` and `linkedPayoutId` without deleting commission/payout history or creating negative balances. |
| **5. Role & Security Checks** | **PASS** | Separate contexts for Unverified Provider, Subscribed Provider, Admin, Super Admin, and Customer; `ADMIN` blocked (`403`) from `PATCH /api/admin/roles`; `CUSTOMER` blocked (`403`) from `POST /api/services`. |
| **6. Responsive & Theme Checks** | **PASS** | Verified desktop (`1440x900`), tablet (`768x1024`), and mobile (`390x844`) in Light and Dark themes with `0` horizontal overflow, `0` unexpected console errors, and `0` HTTP `5xx` responses. |

---

## 2. Defect Discovered & Fixed During Acceptance

- **P2 — Mobile `390x844` Horizontal Overflow on `ServicesPanel` Entitlement Badge (FIXED):**
  - *Reproduction:* On `390x844` mobile in `Dashboard → Services`, the active subscription `<Badge>` used default `whitespace-nowrap`, causing horizontal page overflow.
  - *Fix:* Added `whitespace-normal text-left h-auto py-1 max-w-full` to the subscription `<Badge>` in `src/components/dashboard/services-panel.tsx`.
  - *Re-test:* Re-ran `e2-manual-browser-acceptance.mjs` across `1440x900`, `768x1024`, and `390x844` (Light & Dark) — **PASS** (`0` overflow).

---

## 3. Screenshot Evidence (`e2-manual-screenshots/`)

- `01-provider-verification-restriction.png` — Unverified provider `ServicesPanel` with `Verification Required to Publish` & `Submit KYC Verification`.
- `02-service-publishing-restriction.png` — Provider `Profile & Settings` showing `RESUBMISSION_REQUIRED` and `reviewNotes`.
- `03-subscription-entitlement-summary.png` — Subscribed provider `2/3 slots used (1 left)` banner.
- `04-service-limit-reached.png` — `3/3 slots used (0 left)` and `"You have reached your service limit for your current plan."`.
- `05-admin-provider-eligibility.png` — Admin `/admin/providers/[id]` eligibility view.
- `06-refund-reconciliation-warning.png` — Admin `/admin/refunds` post-payout refund view.
- `07-mobile-390-dark-entitlements.png` — Mobile `390x844` Dark mode (`0` overflow, crisp active tab contrast).

---

## 4. Cleanup Confirmation

All isolated `e2man-*` users, services, bookings, payments, commissions, payouts, refund requests, verification requests, subscriptions, membership plans, sessions, and audit logs were deleted at the end of the run. Existing `@crescent.local` accounts, subscription plans, commission settings, and historical financial records remain untouched.
