# Crescent Phase C3 — Customer Experience & Workflow Polish QA Report

**Repository:** `https://github.com/mokal2002/newcres`  
**Branch:** `main`  
**Date:** 2026-12-26  
**Scope:** Priority 1 (Provider Booking Table), Priority 2 (Saved Address Book & Snapshots), Priority 3 (`GET /api/bookings/[id]` & Details Modal), Priority 5/6 QA & CI.

---

## 1. Migration & Database Verification

- Migration `0007_customer_saved_addresses` tested on a fresh disposable PostgreSQL database (`truelysell_mig_c3`, all 8 migrations `0000_init` through `0007_customer_saved_addresses` applied cleanly) and then deployed to `truelysell` via `npx prisma migrate deploy`.
- `npx prisma generate` succeeded (`v6.19.3`).
- Existing `@crescent.local` accounts, bookings, and financial history were preserved without reset or reseed.

---

## 2. Automated QA Suite Results (`scripts/qa-customer-experience.ts`)

Executed against the production server (`next start` on port 3000):

1. **Saved Address CRUD & Invariants** — **PASS**
   - Rejects invalid Indian PIN code (`"012345"` -> `400`).
   - Auto-defaults first address (`Home`), creates `Work` as default, switches default back to `Home`, and verifies `count(isDefault = true) === 1` in PostgreSQL.
   - Blocks cross-customer `PATCH` and `DELETE` (`404`).
2. **Booking Address Snapshot Immutability** — **PASS**
   - Rejects booking when selected saved address PIN (`400021`) is outside service area (`400001` -> `400`).
   - Creates booking from `Home` (`400001`), snapshots full formatted address & PIN.
   - Edits and deletes `Home` address; verifies historical booking retains the exact original `serviceAddress` and `servicePinCode`.
3. **Dedicated `GET /api/bookings/[id]` RBAC & Privacy** — **PASS**
   - `401` unauthenticated, `403` cross-customer, `403` cross-provider, `403` unassigned staff.
   - `200` for owning customer, owning provider, and admin.
   - Offered staff (`staffAssignmentStatus === "OFFERED"`) receives `200` with `customerContactMasked: true`, `customer.email === null`, `customer.phone === null`, `serviceAddress === null`, and `servicePinCode === "400001"`.
   - After staff accepts (`staffAction: "ACCEPT"`), `customerContactMasked` becomes `false` and full `serviceAddress` is visible.

---

## 3. Static Analysis, Build & Playwright Results

- `npx tsc --noEmit`: **0 errors**
- `npm run lint`: **0 errors** (18 pre-existing warnings)
- `npm run build`: **Succeeded** (61 routes)
- `npx playwright test` (`tests/crescent.spec.ts` against `next start`): **17 / 17 PASSED**
  - All 6 viewports (`1920x1080`, `1440x900`, `1024x768`, `768x1024`, `390x844`, `360x800`) passed with zero horizontal overflow.
  - Provider Dashboard `Client Bookings` table verified visually at `1440x900` in Light (`c3-provider-bookings-1440-light.png`) and Dark (`c3-provider-bookings-1440-dark.png`) themes: `Status` badges are unclipped and `Actions` are directly accessible.
  - Booking Details modal and Customer Saved Addresses section under `Profile & Settings` verified in browser.
- **GitHub Actions `Crescent CI`:** Added `npx tsx scripts/qa-customer-experience.ts` to `.github/workflows/ci.yml` (`Batch 4`) so it runs automatically alongside `Batch 0`–`Batch 6` and `Playwright`.

---

## 4. Remaining Limitations

- Customer saved addresses are stored in `CustomerAddress` while `User.address` remains for legacy profile compatibility; existing users start with an empty address book until they add an address.
- Live Stripe/Razorpay, SMTP, and SMS integrations remain paused per project scope.
