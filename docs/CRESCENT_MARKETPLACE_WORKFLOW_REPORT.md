# Crescent — End-to-End Marketplace Workflow Report

**Date**: 2026-12-22  
**Baseline**: Post-commit `359d97d`  
**Environment**: Local Next.js 16.5.3 + PostgreSQL (`localhost:5433`) + Sandbox Payment Mode

---

## 1. Workflow Classification Summary

| Workflow | Classification | Evidence |
|---|---|---|
| Customer Discovery, Search, Category/Subcategory, Price, Location, Sort & Pagination | **Fully tested** | `src/app/services/page.tsx`, `scripts/qa-marketplace-workflows.ts` |
| Customer Registration, Login, Profile, Reschedule & Cancellation | **Fully tested** | `scripts/qa-marketplace-workflows.ts`, `scripts/qa-product-features.ts`, `tests/crescent.spec.ts` |
| Concurrent Same-Slot Booking Prevention (`pg_advisory_xact_lock`) | **Fully tested** | `scripts/qa-marketplace-workflows.ts` (`201` + `409`), `scripts/qa-full-suite.mjs` |
| Booking Lifecycle Integrity (No Unpaid `PAID`/`IN_PROGRESS`/`COMPLETED`, Terminal State Lock) | **Fully tested** | `src/app/api/bookings/[id]/route.ts`, `scripts/qa-marketplace-workflows.ts` (`409` guards) |
| Provider Onboarding, Verification, Service CRUD & Staff Assignment | **Fully tested** | `scripts/qa-marketplace-workflows.ts`, `scripts/qa-product-features.ts`, `tests/crescent.spec.ts` |
| Sandbox Checkout, Commission & Wallet/Payouts | **Fully tested** | `scratch/e2e-test.mjs`, `scripts/qa-marketplace-workflows.ts`, `scripts/qa-full-suite.mjs` |
| Customer Reviews & Provider Replies | **Fully tested** | `scratch/e2e-test.mjs`, `scripts/qa-marketplace-workflows.ts` |
| Customer–Provider Messaging & Notifications (Unread + Mark Read) | **Fully tested** | `src/app/api/messages/route.ts`, `scripts/qa-marketplace-workflows.ts` |
| External Live Stripe/Razorpay Checkout & Live SMTP/SMS Delivery | **Blocked** (deferred by scope) | Preserved in codebase; external live credentials intentionally paused for local phase |

---

## 2. Fixes Applied During Audit

1. **Marketplace Discovery Category & Pagination Filters (`src/app/services/page.tsx`)**
   - Updated the `category` filter to match both parent category slugs and child subcategory slugs (`OR: [{ slug: category }, { parent: { slug: category } }]`).
   - Preserved `minPrice` and `maxPrice` query parameters in pagination links so filtered result pages retain price bounds.

2. **Booking Lifecycle Integrity (`src/app/api/bookings/[id]/route.ts`)**
   - Blocked transitions out of terminal `COMPLETED` and `CANCELLED` booking states (`409 Conflict`).
   - Blocked `PATCH` status transitions of unpaid bookings (`paymentStatus !== "PAID"`) into `PAID`, `CONFIRMED`, `IN_PROGRESS`, or `COMPLETED` (`409 Conflict`), and removed the silent `paymentStatus: "PAID"` override so bookings only become paid through verified payment flows.

---

## 3. Automated Verification Results

All checks below ran after the final code edits and passed with 0 failures:

| Check / Suite | Scope | Result |
|---|---|---|
| `npx tsc --noEmit` | Full TypeScript type check | **Pass** (0 errors) |
| `npm run build` | Production Next.js build | **Pass** (57/57 static pages + dynamic/API routes) |
| `e2e-test.mjs` | Core backend E2E (auth, RBAC, bookings, sandbox checkout, payouts, reviews, messaging) | **38 / 38 passed** |
| `scripts/qa-marketplace-workflows.ts` | Discovery filters, slot collision (`201+409`), unpaid/terminal `409` guards, RBAC `403`, reschedule, sandbox payment, staff assignment, `IN_PROGRESS` -> `COMPLETED`, review + reply, messaging + notifications, cancellation | **8 / 8 passed** |
| `scripts/qa-product-features.ts` | Password change, provider verification, account deletion request, reschedule, refund request, public CMS routes | **6 / 6 passed** |
| `scripts/qa-full-suite.mjs` | Multi-role RBAC, IDOR, SQLi/XSS sanitization, concurrent slot & refund double-credit protection, negative wallet guard, Super Admin audit logs | **23 / 23 passed** |
| `npx playwright test` | 6 viewports (`1920x1080` down to `360x800`) + Customer, Provider, Staff, Admin, Super Admin & Razorpay Checkout UI flows | **16 / 16 passed** |
| `node scripts/qa-reset.mjs` | Isolated `@qa.crescent.local` data cleanup | **Pass** (`cleanedUsers: 20`) |
