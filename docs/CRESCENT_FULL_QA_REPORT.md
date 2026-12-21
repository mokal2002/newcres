# Crescent — Full Application QA & Stress Test Report

**Date**: 2026-12-21  
**Target Environment**: Local Next.js 16.5.3 (Turbopack) at `http://localhost:3000` + PostgreSQL (`localhost:5433`)

---

## 1. Executive Coverage Summary
- **Total Page Routes Discovered & Compiled**: 73 (`src/app/**/page.tsx`)
- **Total API Endpoints Discovered & Compiled**: 46 (`src/app/api/**/route.ts`)
- **Placeholder / Dead Links Found**: 0 (`href="#"`, `href=""`, or empty `onClick` handlers)
- **Roles Tested**: 4 (`CUSTOMER`, `PROVIDER`, `STAFF`, `ADMIN` + `/admin` Super Admin Control Panel)
- **Isolated Synthetic QA Pool** (`scripts/qa-seed.mjs` / `scripts/qa-reset.mjs`): 2 Admins, 5 Providers, 3 Staff, 10 Customers (`@qa.crescent.local`)
- **Automated Test Suites Executed Post-Fix**:
  - `npx tsc --noEmit` & `npm run build`: **PASS** (0 errors, 51/51 static/route checks)
  - Existing Backend E2E Suite (`e2e-test.mjs`): **38 / 38 PASS** (0 failures)
  - Security, RBAC, IDOR, Workflow & Concurrency Suite (`scripts/qa-full-suite.mjs`): **23 / 23 PASS** (0 failures)
  - Playwright Browser & Responsive Suite (`npx playwright test`): **14 / 14 PASS** (6 viewports `1920x1080`, `1440x900`, `1024x768`, `768x1024`, `390x844`, `360x800` + Customer, Provider, Staff, Admin, `/admin` RBAC, and Super Admin module navigation with 0 console/page errors and 0 horizontal overflow)
- **Bugs Discovered & Fixed**: 4 (see `docs/CRESCENT_BUG_TRACKER.md`), 0 critical/high bugs remaining.

---

## 2. Security, RBAC & Database Integrity Findings
- **Unauthenticated & Invalid JWT**: `/api/bookings`, `/api/admin/overview` return `401 Unauthorized` when unauthenticated or given an invalid `truelysell_session` cookie.
- **Role Enforcement**: Customers, Providers, and Staff receive `403 Forbidden` on `/api/admin/*` routes and are redirected away from `/admin` to `/dashboard`.
- **IDOR Prevention**: Cross-provider service modification (`PATCH /api/services/[id]`) and cross-customer booking cancellation (`PATCH /api/bookings/[id]`) return `403 Forbidden`.
- **Self-Lockout Guard**: Admins cannot suspend or demote their own active account (`409 Conflict`).
- **XSS & SQLi Handling**: `sanitizeHtmlContent` strips `<script>`/`<iframe>`/inline event handlers on CMS pages; Prisma parameterized queries handle SQLi-style search strings safely (`200 OK`).
- **Concurrency & Financial Integrity**: Simultaneous same-slot booking returns `201 + 409` via PostgreSQL `pg_advisory_xact_lock`; concurrent refund processing returns `200 + 409` preventing double wallet credits; negative wallet debits return `409 Conflict`.

---

## 3. API Load & Stress Test Results (`scripts/qa-stress-test.mjs`)
Targets: `/`, `/services`, `/api/services?q=Cleaning`, `/api/categories`, `/api/bookings` (auth), `/api/notifications` (auth), `/api/admin/overview` (auth).  
Host hardware: 12 CPUs, 16,072 MB total RAM (~3,241 MB free during run), runner RSS 61 MB.

| Stage (Concurrent VUs) | Total Requests | Errors | Error Rate | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | Throughput (req/s) | Duration (s) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 10 VUs (10 req/VU) | 100 | 0 | 0.00% | 4029 | 7574 | 10738 | 10738 | 2.3 | 43.5 |
| 25 VUs (8 req/VU) | 200 | 0 | 0.00% | 9387 | 14216 | 15131 | 15529 | 2.5 | 80.19 |
| 50 VUs (6 req/VU) | 300 | 0 | 0.00% | 8250 | 23042 | 25605 | 28557 | 4.3 | 69.15 |
| 100 VUs (4 req/VU) | 400 | 0 | 0.00% | 29025 | 42308 | 44642 | 45580 | 3.3 | 122.19 |

---

## 4. Test Environment Limitations
1. **Dev Server Latency**: Load tests ran against single-process `next dev` (Turbopack) rather than a multi-worker production `next start` / clustered deployment; therefore p50/p95 latencies reflect uncompiled/dev-mode overhead (~2.3–4.3 req/s), though **0% errors** were observed across all 1,000 requests.
2. **External Integrations**: Stripe checkout, SMTP email dispatch, and Twilio SMS were tested in sandbox/no-op mode because live external API credentials are intentionally not configured in the local `.env`.
3. **Soak Duration**: Stress stages ran sequentially (~315 seconds total across 1,000 requests) rather than a 30-minute continuous soak test.
