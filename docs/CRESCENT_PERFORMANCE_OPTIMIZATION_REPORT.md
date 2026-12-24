# Crescent — Performance Optimization & Database Indexing Report

**Repository:** `https://github.com/mokal2002/newcres` (`main`)  
**Date:** 2026-12-24  
**Environment:** Local PostgreSQL 16 (`localhost:5433`, DB `truelysell`) + Next.js 16.5.3 Production Server (`npm start`)

---

## 1. Priority 0 — Database Indexes Added (`0002_phase_a_indexes`)

| Table | Index Name | Columns | Target Queries |
|---|---|---|---|
| `Booking` | `Booking_serviceId_startDate_idx` | `(serviceId, startDate)` | Service slot conflict checks & `/api/services/[id]/availability` |
| `Booking` | `Booking_staffId_startDate_idx` | `(staffId, startDate)` | Staff double-booking checks & staff availability |
| `Booking` | `Booking_providerId_createdAt_idx` | `(providerId, createdAt)` | `GET /api/bookings?scope=provider` ordered by `createdAt desc` |
| `Booking` | `Booking_customerId_createdAt_idx` | `(customerId, createdAt)` | Customer `GET /api/bookings` ordered by `createdAt desc` |
| `Payment` | `Payment_status_createdAt_idx` | `(status, createdAt)` | Admin finance transaction queries |
| `Payout` | `Payout_providerId_createdAt_idx` | `(providerId, createdAt)` | Provider wallet & payout history |
| `Payout` | `Payout_status_createdAt_idx` | `(status, createdAt)` | Admin payout queue |
| `Notification` | `Notification_userId_createdAt_idx` | `(userId, createdAt)` | `GET /api/notifications` latest 30 alerts |
| `Message` | `Message_conversationId_createdAt_idx` | `(conversationId, createdAt)` | Conversation thread ordering & latest message |
| `RefundRequest` | `RefundRequest_createdAt_idx` | `(createdAt)` | Admin refund queue ordering |

### PostgreSQL `EXPLAIN ANALYZE` Evidence
- **Before (`0001`)**: Both `(serviceId, startDate)` and `(staffId, startDate)` booking conflict queries executed `Seq Scan on "Booking"`.
- **After (`0002_phase_a_indexes`)**:
  - `Booking_serviceId_startDate_idx`: `Bitmap Index Scan on "Booking_serviceId_startDate_idx"` (`0.026 ms` index scan, `0.106 ms` total).
  - `Booking_staffId_startDate_idx`: `Index Scan using "Booking_staffId_startDate_idx" on "Booking"` (`0.246 ms` total).

---

## 2. Priority 0 — `POST /api/bookings` Notification Optimization

- Replaced sequential `await prisma.notification.create(...)` calls (provider + optional staff) with a single batched `await prisma.notification.createMany({ data: notificationsToCreate })` wrapped in `try/catch` (logging failures without failing the committed booking).
- **Measured `POST /api/bookings` Latency (3 consecutive requests with assigned `staffId`)**:
  - **Before**: `[128, 64, 45]` ms (avg **`79 ms`**)
  - **After**: `[47, 34, 34]` ms (avg **`38 ms`**, **-51.9%**)

---

## 3. Priority 1 — Targeted Performance Audit Findings

| File | Problem | Risk | Proposed / Applied Fix |
|---|---|---|---|
| `prisma/schema.prisma` (`Booking`, `Payment`, `Payout`, `Notification`, `Message`, `RefundRequest`) | Missing composite filter+sort indexes (`(serviceId, startDate)`, `(staffId, startDate)`, `(userId, createdAt)`, etc.) | Sequential table scans as bookings/notifications grow | **Applied** in `0002_phase_a_indexes` |
| `src/app/api/bookings/route.ts` (`GET`) | Returned all matching bookings unconditionally | Unbounded payload size on large accounts | **Applied** backward-compatible opt-in `page`/`pageSize` pagination |
| `src/app/api/bookings/route.ts` (`POST`) | Sequential post-commit `notification.create` writes | Extra DB round-trip latency; uncaught error could fail booking response | **Applied** single `notification.createMany` inside `try/catch` |
| `src/app/api/admin/reviews/route.ts` & `src/app/api/admin/refunds/route.ts` (`GET`) | `refunds` unbounded `findMany()`; `reviews` capped at `100` without pagination | Unbounded admin table payloads | **Applied** backward-compatible opt-in `page`/`pageSize` pagination |
| `src/lib/storage.ts` & `src/app/api/upload/route.ts` | Client `file.type` & `file.name` trusted; stored under `public/uploads/` | MIME spoofing & executable HTML/SVG serving | **Applied** magic-byte signature validation + storage outside `public/` + `nosniff` |

---

## 4. Production-Mode Stress Test Comparison (`scripts/qa-stress-test.mjs`)

| Concurrency | Baseline Before Phase A (p50 / p95 / p99 / RPS) | After Phase A (p50 / p95 / p99 / RPS) | Error Rate |
|---|---|---|---|
| **10 VUs** (100 reqs) | `189 ms` / `1,516 ms` / `1,714 ms` / `27.9 rps` | **`96 ms` / `441 ms` / `540 ms` / `70.4 rps`** | `0%` |
| **25 VUs** (200 reqs) | `364 ms` / `895 ms` / `997 ms` / `57.6 rps` | **`198 ms` / `459 ms` / `526 ms` / `101.7 rps`** | `0%` |
| **50 VUs** (300 reqs) | `641 ms` / `1,834 ms` / `1,949 ms` / `64.9 rps` | **`347 ms` / `815 ms` / `870 ms` / `117.9 rps`** | `0%` |
| **100 VUs** (400 reqs) | `974 ms` / `2,410 ms` / `2,513 ms` / `78.6 rps` | **`681 ms` / `1,512 ms` / `1,693 ms` / `122.5 rps`** | `0%` |

*(Previous historical validation baseline at 100 VUs was `p50: 1,079 ms`, `p95: 2,507 ms`.)*
