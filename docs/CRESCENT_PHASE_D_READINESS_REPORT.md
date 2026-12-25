# Crescent Phase D — Pilot Readiness & Verification Report

**Repository:** `https://github.com/mokal2002/newcres`  
**Branch:** `main`  
**Date:** 2026-12-26

---

## 1. Readiness Classification Matrix

| Area | Classification | Evidence & Notes |
|---|---|---|
| **Core Marketplace & Multi-Provider Isolation** | **VERIFIED** | `qa-multi-provider-isolation.ts`, `qa-provider-operations.ts`, `qa-marketplace-workflows.ts` |
| **Customer Saved Address Book & Booking Details** | **VERIFIED** | `0007_customer_saved_addresses`, `qa-customer-experience.ts`, Phase C3 manual browser acceptance |
| **Mobile Dashboard Tab Contrast (`390x844`)** | **VERIFIED** | Fixed active tab contrast in `DashboardShell` (`!bg-primary !text-primary-foreground`), verified in Light & Dark modes |
| **Provider Onboarding Checklist & Verification Lifecycle** | **VERIFIED** | `ProviderOnboardingChecklist`, private KYC upload in `ProfilePanel`, `RESUBMISSION_REQUIRED` + `reviewNotes` + document viewer in `/admin/verifications` |
| **Session Security, RBAC & Private Upload Protection** | **VERIFIED** | `qa-session-security.ts`, `qa-production-security.ts` (`401`/`403` on private KYC docs, SHA-256 reset tokens) |
| **Sandbox Payment, Commission, Wallet & Refunds** | **VERIFIED** | `qa-payment-audit-tests.ts`, `qa-payment-gateway-tests.mjs`, `qa-phase-c2-acceptance.ts` (`SandboxGateway` blocked with `503` in prod) |
| **Live Razorpay / Stripe Payments** | **BLOCKED (Config Required)** | `RazorpayGateway` & `StripeGateway` implemented; awaiting owner merchant keys & live webhook verification |
| **SMTP Email Delivery** | **BLOCKED (Config Required)** | Nodemailer + `NotificationOutbox` implemented; runs in sandbox mode until `SMTP_*` credentials are configured |
| **SMS / Phone OTP** | **NOT IMPLEMENTED (External Provider)** | `SmsTemplate` admin UI exists; no external SMS gateway wired; email+password login preserved |
| **Business Policies & Commission Rules** | **REQUIRES OWNER APPROVAL** | Draft policies in `CRESCENT_BUSINESS_POLICIES_DRAFT.md` awaiting owner/legal review; `PlatformSetting` ready |
| **Docker Production Package & Backups** | **VERIFIED WITH LIMITATIONS** | `Dockerfile`, `docker-compose.yml`, worker healthcheck, and `backup-db`/`restore-db` verified; in-memory rate limiter limits deployment to single web instance until Redis is added |

---

## 2. Phase D Code Changes

1. **Mobile Tab Contrast Fix (`src/components/dashboard/dashboard-shell.tsx`):** Enforced `data-[state=active]:!bg-primary data-[state=active]:!text-primary-foreground` so active tab labels remain high-contrast on `390x844` mobile in Light and Dark themes.
2. **Provider Onboarding Checklist (`src/components/dashboard/provider-onboarding-checklist.tsx`):** Added real DB-driven 6-step onboarding checklist with deep links to `Profile & Settings`, `Services`, `Availability & Hours`, and `Staff Management`.
3. **Private KYC Upload & Resubmission Loop (`src/components/dashboard/profile-panel.tsx`, `src/app/api/admin/verifications/route.ts`, `src/app/admin/verifications/page.tsx`):** Added direct private file upload (`folder=verifications`), `RESUBMISSION_REQUIRED` status with mandatory `reviewNotes`, authorized document link in Admin queue, and `reviewNotes` feedback display to providers.

---

## 3. Verification Summary

- `npx prisma migrate status`: 8 migrations applied, schema up to date.
- `npx tsc --noEmit`, `npm run lint`, `npm run build`, Playwright, and GitHub Actions `Crescent CI` (`Batch 0`–`Batch 6` + `Playwright`) executed after final Phase D edits (see Phase 11 results).

---

## 4. Remaining Dependencies Before Public Launch

1. Owner review and legal approval of `docs/CRESCENT_BUSINESS_POLICIES_DRAFT.md`.
2. Live Razorpay merchant credentials & webhook verification.
3. Production SMTP credentials & live password-reset email test.
4. Hosting provider selection & HTTPS reverse-proxy setup (single-instance pilot ready; Redis required before multi-instance scaling).
