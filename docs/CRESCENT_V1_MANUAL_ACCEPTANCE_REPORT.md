# Crescent v1 — Final Manual Acceptance Report

**Date**: 2026-12-22  
**Baseline Commit**: `eacdd19`  
**Environment**: Local Next.js 16.5.3 (`http://localhost:3000`) + PostgreSQL (`localhost:5433`)  
**Release Decision**: **CRESCENT v1 FROZEN & READY FOR NEXT PHASE**

---

## 1. Health & Database Connectivity

- `GET /api/health` returned `200 OK`: `{"status":"ok","database":"connected"}`.
- Server logs inspected across all manual test actions: zero uncaught exceptions or unexpected `500` errors.
- Isolated `@qa.crescent.local` test data cleaned up via `node scripts/qa-reset.mjs` (`cleanedUsers: 21`).

---

## 2. Manual Browser-Based Acceptance Results

Executed via live browser session (`http://localhost:3000`) with zero console errors, zero broken images, and zero unexpected failed network requests:

| Test Area | Result | Verified Observations |
|---|---|---|
| Public Marketplace (`/`, `/services`, `/categories`, `/providers`, `/services/qa-deep-clean-service`) | **PASS** | HTTP 200, zero broken images, zero console errors |
| Light & Dark Themes | **PASS** | Clean theme toggle (`light` / `dark`) across public pages and `/admin/*` |
| Responsive Layouts (`1440x900`, `768x1024`, `390x844`) | **PASS** | Zero horizontal overflow (`375px` body width on `390x844`), working mobile navigation drawer |
| Customer Workflow (`qa-customer-3@qa.crescent.local`) | **PASS** | Logged in, created booking `TS-453253-QXL` (`2026-12-28` `10:30 AM`), persisted across page reload |
| Provider Workflow (`qa-provider-1@qa.crescent.local`) | **PASS** | Viewed `TS-453253-QXL`, assigned `QA Staff 1`, approved to `PAY TO CONFIRM`, verified `My Services` & `Wallet & Payouts` tabs |
| Staff Workflow (`qa-staff-1@qa.crescent.local`) | **PASS** | Verified `Assigned Jobs` shows `TS-453253-QXL`; `/admin` redirected to `/dashboard` |
| Admin Workflow (`qa-admin-1@qa.crescent.local`) | **PASS** | Accessed `/admin` & `/admin/roles`; clicking Save on `CUSTOMER` role matrix returned `403 Forbidden` with error toast |
| Super Admin Workflow (`qa-superadmin-1@qa.crescent.local`) | **PASS** | Accessed `/admin`, `/admin/users`, `/admin/bookings` (showing `TS-453253-QXL`), and `/admin/audit-logs` cleanly in Light & Dark modes |

---

## 3. Minor Non-Blocking UI Observations

1. On `/admin` at `1440x900`, the 6-column KPI card titles truncate with ellipsis (e.g. `Custom...`, `Active P...`).
2. In Next.js dev mode, the bottom-left dev indicator (`N`) overlaps the left edge of the `View Marketplace` sidebar link (not present in production builds).
3. In the `/admin` sidebar header, the role pill displays `ADMIN` even when logged in as `SUPER_ADMIN` (the subtitle reads `Super Admin`).

---

## 4. Remaining Deferred Limitations (Unchanged from `CRESCENT_V1_FINAL_AUDIT.md`)

- Live external Stripe/Razorpay payment credentials and live SMTP/SMS delivery remain paused per project scope (Sandbox mode active).
- Hosting/deployment configuration remains deferred for the next separately planned phase.

---

## 5. Final Sign-Off

All automated and manual acceptance criteria passed with zero blocking defects. **Crescent v1 is declared frozen at commit `eacdd19`.**
