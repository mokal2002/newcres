# Crescent Phase C2 — Complete End-to-End Marketplace Business Acceptance Report

**Repository:** `https://github.com/mokal2002/newcres`  
**Branch:** `main`  
**Baseline Commit:** `dd861a6`  
**Date:** 2026-12-25  
**Scope:** End-to-end business acceptance testing across Customer, Provider, Staff, Admin, and Super Admin workflows, multi-provider isolation, SandboxGateway finance, Playwright UI/responsive/theme checks, and regression validation.

---

## 1. Executive Summary

Crescent was exercised end-to-end as a connected multi-provider service marketplace against a live local server (`next start` production build for browser/Playwright and `next dev` with `PAYMENT_GATEWAY=sandbox` for SandboxGateway finance), PostgreSQL 16 (`truelysell`, 7 applied migrations), and the live `NotificationOutbox` worker (`scripts/notification-worker.ts`).

- **Critical / High (P0/P1) Defects Found:** **0**
- **Medium / Usability (P2/P3) Observations:** **3** (documented in Section 6; no unrelated feature changes introduced)
- **Automated E2E Business Acceptance (`scripts/qa-phase-c2-acceptance.ts`):** **13 / 13 checkpoints PASSED** (with automatic cleanup of all `c2-*` test records)
- **Playwright Baseline (`tests/crescent.spec.ts` on `next start`):** **16 / 16 PASSED**
- **Phase C2 Browser Acceptance (`scripts/qa-c2-browser-acceptance.mjs` on `next start`):** **PASSED** (11 screenshots, 0 console/page errors, 0 `5xx` responses, 0 broken images, 0 horizontal page overflow)

---

## 2. Workflow Classification Matrix

| Area | Workflow | Classification | Evidence |
|---|---|---|---|
| **Customer** | Registration, login, session persistence | **VERIFIED** | `qa-phase-c2-acceptance.ts`, `crescent.spec.ts` |
| **Customer** | Profile management & password change + session revocation | **VERIFIED** | `PATCH /api/auth/me`, `POST /api/auth/change-password` -> prior session `401` |
| **Customer** | Saved addresses | **VERIFIED WITH LIMITATIONS** | Single profile `address`/`city`/`country` + per-booking `serviceAddress`/`servicePinCode` snapshot; no multi-address book table |
| **Customer** | Service search, category/location/PIN filters & pricing (`FIXED`, `HOURLY`, `STARTING_FROM`) | **VERIFIED** | `GET /api/services?q=...&pinCode=...`, `qa-phase-c2-acceptance.ts` |
| **Customer** | Booking creation, rescheduling, cancellation, notifications, reviews & provider replies | **VERIFIED** | `qa-phase-c2-acceptance.ts`, live `notification-worker.ts` |
| **Provider** | Registration, private verification upload & admin approval | **VERIFIED** | `POST /api/upload` (`verifications`), `401` unauth / `403` non-owner / `200` owner & admin, `PATCH /api/admin/verifications` |
| **Provider** | Business profile, service publishing, PIN areas, weekly availability & holidays | **VERIFIED** | `PUT /api/provider/availability`, `POST /api/services` |
| **Provider** | Staff management, skills (`serviceIds`), schedules, calendar & notifications | **VERIFIED** | `POST /api/staff`, `qa-scheduling-ui.ts`, `qa-c2-browser-acceptance.mjs` |
| **Staff** | Manual assignment (assign -> notify -> reject -> reassign -> accept) | **VERIFIED** | `PATCH /api/bookings/[id]`, `qa-phase-c2-acceptance.ts` |
| **Staff** | Offer to My Staff + concurrent accept race (`[200, 409]`) + cross-provider isolation (`403`) | **VERIFIED** | `qa-phase-c2-acceptance.ts`, `qa-multi-provider-isolation.ts` |
| **Booking Lifecycle** | `PENDING` -> `PAY_TO_CONFIRM` -> `PAID` -> `IN_PROGRESS` -> `COMPLETED` -> Review & Reply + slot conflict `409` | **VERIFIED** | `qa-phase-c2-acceptance.ts` |
| **Finance (Sandbox)** | Checkout, verification, duplicate idempotency, commission, wallet, refund approval, payout disbursement, `INR` currency | **VERIFIED** | `qa-phase-c2-acceptance.ts`, `qa-payment-audit-tests.ts`, `qa-payment-gateway-tests.mjs`; production mode rejects `SandboxGateway` (`503`) as designed |
| **Finance (Live)** | Live Stripe / Razorpay / SMTP / SMS delivery | **NOT VERIFIED** | Intentionally paused per Phase C2 rules; SandboxGateway only |
| **Admin / Super Admin** | Verifications, bookings, refunds, payouts, reports, audit logs, memberships, `ADMIN` vs `SUPER_ADMIN` RBAC separation | **VERIFIED** | `ADMIN` `403` vs `SUPER_ADMIN` `200` on `PATCH /api/admin/roles`; `/admin` UI verified |
| **Multi-Provider** | Isolated Provider A (`400001`) vs Provider B (`110001`) simultaneous bookings, staff, calendars & earnings | **VERIFIED** | `qa-phase-c2-acceptance.ts`, `qa-multi-provider-isolation.ts` |

---

## 3. Role-by-Role Verification Summary

- **Customer (`c2-*-cust1`, `c2-*-cust2`, `qa-customer-1@crescent.local`):**
  - Registered, logged in, updated profile address/city/phone, verified persistence across fresh login, changed password (revoking prior session token with `401`), discovered services by keyword & PIN code, verified out-of-area PIN rejection (`400`) and same-slot conflict (`409`), completed Sandbox payment, rescheduled, requested refund, submitted review, and verified delivered notifications.
- **Provider (`c2-*-prova`, `c2-*-provb`, `qa-provider-a@crescent.local`):**
  - Uploaded private KYC PDF (`verifications` folder), verified `401`/`403`/`200` access control, received admin approval (`isVerifiedProvider: true`), configured PIN codes, weekly availability, holidays, buffer/notice rules, published `FIXED`/`HOURLY`/`STARTING_FROM` services, created 2 staff each with `serviceIds` & schedules, replied to review, requested payout, and received `PAID` disbursement.
- **Staff (`c2-*-sa1/2`, `c2-*-sb1/2`, `qa-staff-a1@crescent.local`):**
  - Received manual assignments, rejected/accepted jobs, updated status (`IN_PROGRESS` -> `COMPLETED`), raced on `OFFERED` jobs yielding exact `[200, 409]`, and failed cross-provider access with `403`.
- **Admin & Super Admin (`qa-admin@crescent.local`, `qa-superadmin@crescent.local`):**
  - Approved provider verifications, processed customer refund requests, disbursed provider payouts, inspected audit logs and overview KPIs, and enforced `SUPER_ADMIN`-only `PATCH /api/admin/roles` (`ADMIN` received `403`).

---

## 4. Browser Acceptance & Screenshot Evidence

Tested in headless Chromium via `tests/crescent.spec.ts` (16/16 pass) and `scripts/qa-c2-browser-acceptance.mjs` (11 screenshots, 0 console/page errors, 0 `5xx` errors, 0 broken images, 0 horizontal page overflow) against `npm run start`:

- Viewports verified: `1920x1080`, `1440x900`, `1024x768`, `768x1024`, `390x844`, `360x800`.
- Themes verified: Light and Dark mode toggles on public marketplace and dashboards.
- Captured evidence (`c2-screenshots/`):
  - `01-home-desktop-light.png`, `02-home-desktop-dark.png`, `03-services-desktop.png`, `04-service-detail.png`
  - `05-services-tablet.png`, `06-home-mobile.png`
  - `07-customer-dashboard.png`, `08-provider-dashboard.png`, `09-staff-dashboard.png`
  - `10-superadmin-dashboard.png`, `11-superadmin-audit-logs.png`

---

## 5. Regression & CI Validation

- `npx prisma migrate status`: 7 migrations applied, schema up to date (`truelysell` at `localhost:5433`).
- `npx tsc --noEmit`: 0 errors.
- `npm run lint`: 0 errors (18 pre-existing warnings).
- `npm run build`: succeeded (60 routes).
- GitHub Actions `Crescent CI`: runs all checks (`prisma migrate deploy`, `tsc --noEmit`, `lint`, `build`, `Batch 0`–`Batch 6` backend QA, and Playwright).

---

## 6. Remaining Limitations & Prioritized Recommendations (P2/P3)

1. **P2 — Provider Dashboard `Client Bookings` Table Width (`08-provider-dashboard.png`):** At `1440x900`, the `Status` badge column clips slightly on the right edge inside the table card container and pushes the `Actions` column to horizontal scroll. Recommend tightening column padding/widths or hiding secondary inline metadata on `xl` viewports.
2. **P2 — Customer Multi-Address Book:** Customers currently store one default `address`/`city`/`country` on `User` and enter per-booking `serviceAddress`/`servicePinCode`. Add a `SavedAddress` model in a future phase if repeat-customer address selection is desired.
3. **P3 — Booking `GET /api/bookings/[id]` Convenience Endpoint:** Single-booking reads currently filter `GET /api/bookings` on the client; adding a dedicated `GET /api/bookings/[id]` handler with the same ownership guard would simplify deep-link refreshes.
4. **External Integrations (Deferred):** Configure live Stripe/Razorpay keys, SMTP credentials, and SMS provider credentials in a dedicated deployment phase before production launch.
