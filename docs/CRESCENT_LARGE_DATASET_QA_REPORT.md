# Crescent — Large-Dataset Benchmark & Scalability QA Report

**Date:** 2026-12-25
**Environment:** Production Next.js build (`npm run start`) against disposable PostgreSQL 16 database `truelysell_scale_b4` (17,500+ synthetic rows).

---

## 1. Synthetic Dataset Volumes

- **Users:** 2,000 (1,500 customers + 500 providers)
- **Staff:** 500
- **Services:** 2,000
- **Bookings:** 4,000
- **Payments:** 3,000
- **Notifications:** 4,000
- **Audit Logs:** 2,000

---

## 2. Production API Latency & Payload Benchmark (20 runs per endpoint)

| Endpoint | p50 (ms) | p95 (ms) | p99 (ms) | Payload (KB) |
|---|---:|---:|---:|---:|
| `GET /api/admin/overview?range=30d` | 74.58 | 131.43 | 131.43 | 33.76 |
| `GET /api/admin/users?page=1&pageSize=20` | 40.06 | 63.00 | 63.00 | 6.37 |
| `GET /api/admin/bookings?page=1&pageSize=20` | 56.42 | 84.86 | 84.86 | 21.23 |
| `GET /api/admin/finance?view=transactions&page=1&pageSize=20` | 31.46 | 44.26 | 44.26 | 12.47 |
| `GET /api/admin/audit-logs?page=1&pageSize=20` | 23.10 | 34.27 | 34.27 | 6.02 |
| `GET /api/admin/reports?type=refunds&page=1&pageSize=20` | 17.88 | 28.87 | 28.87 | 0.06 |

---

## 3. Scalability QA (`scripts/qa-admin-scalability.ts`)

**Result:** **7 / 7 PASS**

Verified:
- Admin users pagination (`page`, `pageSize`, `total`, `totalPages`) and non-overlapping stable ordering.
- Provider role filtering with pagination.
- Bookings pagination and empty search result handling (`total: 0`, `totalPages: 1`).
- Finance (`transactions`, `wallets`, `payouts`), reports (`refunds`, `admin-earnings`), and audit-log pagination.
- Maximum `pageSize` (`100` allowed, `101` rejected `400`) and invalid `page`/`pageSize` (`0`, `-1`, `abc`) rejected (`400`).
- Cross-role isolation (`403` for `CUSTOMER`, `PROVIDER`, `STAFF`).
- Admin overview aggregated metrics, `revenueByCurrency`, and `activitySeries`.
