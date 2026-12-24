# Crescent — API Opt-In Pagination Report

**Repository:** `https://github.com/mokal2002/newcres` (`main`)  
**Date:** 2026-12-24

---

## 1. Backward-Compatible Opt-In Pagination Design

Existing dashboard and calendar consumers (`BookingsPanel`, `ProviderCalendarPanel`) expect the full `bookings` array when calling `GET /api/bookings` without pagination parameters. To preserve 100% compatibility while supporting bounded queries:

- **When `page` and `pageSize` are omitted**: Endpoints return the exact legacy payload (`{ bookings }` / `{ reviews }` / `{ refunds }`) without a `pagination` envelope.
- **When `page` or `pageSize` is supplied**:
  - Defaults: `page = 1`, `pageSize = 20`, maximum `pageSize = 100`.
  - Validation (`GET /api/bookings`): Non-integer or out-of-range `page` (`< 1`) or `pageSize` (`< 1` or `> 100`) returns `400 Bad Request`.
  - Execution: Runs `prisma.<model>.findMany({ ..., skip, take })` and `prisma.<model>.count({ where })` in parallel via `Promise.all`.
  - Response: `{ ..., pagination: { page, pageSize, total, totalPages } }`.

---

## 2. Endpoints Updated

| Endpoint | Role / Isolation Scope | Pagination Support |
|---|---|---|
| `GET /api/bookings` | `CUSTOMER` (`customerId`), `PROVIDER` (`providerId`), `STAFF` (assigned/offered for own provider), `ADMIN`/`SUPER_ADMIN` (`scope=all`) | Opt-in `page` & `pageSize` (`1..100`) |
| `GET /api/admin/reviews` | `ADMIN` / `SUPER_ADMIN` | Opt-in `page` & `pageSize` (`1..100`) |
| `GET /api/admin/refunds` | `ADMIN` / `SUPER_ADMIN` | Opt-in `page` & `pageSize` (`1..100`) |

---

## 3. Verification Results (`scripts/qa-phase-a.ts`)

- Legacy `GET /api/bookings?scope=provider` (no `page`/`pageSize`): returns `{ bookings }` with `pagination === undefined` (`200`).
- Paginated `GET /api/bookings?scope=provider&page=1&pageSize=2`: returns `<= 2` items + `{ page: 1, pageSize: 2, total, totalPages }` (`200`).
- Invalid queries (`page=0`, `page=-1`, `pageSize=101`, `pageSize=abc`): all return `400`.
- Cross-provider isolation: Provider A paginated results contain only Provider A bookings; Provider B paginated results contain only Provider B bookings.
