# Crescent — Multi-Provider Isolation Report

**Date**: 2026-12-23  
**Baseline**: `c158c39` -> updated with Workflow B & isolation tests  
**Classifications**: `VERIFIED` | `VERIFIED WITH LIMITATIONS` | `NOT VERIFIED` | `FAILED`

---

## 1. Isolation Matrix & Classification

| Domain | Enforcement Mechanism | Result | Evidence |
|---|---|---|---|
| **Services** (`POST`/`GET`/`PATCH`/`DELETE /api/services*`) | `POST` derives `providerId: user.id`; `GET ?scope=mine` filters `providerId: user.id`; `GET /[id]` returns `404` for unpublished services; `PATCH`/`DELETE` enforce `403` for non-owners | **VERIFIED** | `scripts/qa-multi-provider-isolation.ts`, `scripts/qa-provider-operations.ts` |
| **Staff Management** (`GET`/`POST`/`PATCH`/`DELETE /api/staff`) | All queries and mutations scoped to `providerId === user.id`; cross-provider edits/deactivations return `403` | **VERIFIED** | `scripts/qa-multi-provider-isolation.ts`, `scripts/qa-provider-operations.ts` |
| **Bookings & Customer Details** (`GET`/`POST /api/bookings`, `PATCH /api/bookings/[id]`) | `providerId` always derived from `service.providerId`; `GET` filters by `customerId`, `providerId`, or `staffId`/employer `OFFERED`; cross-provider & cross-customer `PATCH` returns `403` | **VERIFIED** | `scripts/qa-multi-provider-isolation.ts`, `scripts/qa-full-suite.mjs` |
| **Reviews & Provider Replies** (`PATCH /api/reviews/[id]`) | Checks `review.service.providerId === user.id` (`403` otherwise) | **VERIFIED** | `src/app/api/reviews/[id]/route.ts`, `scripts/qa-marketplace-workflows.ts` |
| **Wallet, Commissions & Payouts** (`GET`/`POST /api/payouts`) | Scopes commissions & payouts to `providerId === user.id`; blocks negative wallet balances (`409`); manual wallet adjustments restricted to `SUPER_ADMIN` | **VERIFIED** | `src/app/api/payouts/route.ts`, `scripts/qa-admin-superadmin.ts`, `scripts/qa-full-suite.mjs` |
| **Notifications & Messages** (`/api/notifications`, `/api/messages`) | Notifications target explicit recipient `userId`; `GET /api/messages` enforces participant IDs | **VERIFIED** | `src/app/api/bookings/[id]/route.ts`, `scripts/qa-marketplace-workflows.ts` |
| **PIN Code Service Areas** (`src/lib/pincode.ts`, `/api/services`, `/api/bookings`) | Backend validates 6-digit Indian PIN (`^[1-9][0-9]{5}$`), rejects out-of-area bookings (`400`), preserves existing bookings if PINs change | **VERIFIED WITH LIMITATIONS** | Format-validated locally without an external postal API; verified in `scripts/qa-provider-operations.ts` |
| **Admin Provider Oversight** (`/api/admin/providers/[id]`, `/admin/providers/[id]`) | `ADMIN` & `SUPER_ADMIN` only (`403` for others); excludes `passwordHash` & tokens | **VERIFIED** | `scripts/qa-provider-operations.ts`, `scripts/qa-multi-provider-isolation.ts` |

---

## 2. Known Limitations

- **Indian PIN Code Verification**: Validates official 6-digit format (`^[1-9][0-9]{5}$`) and configured provider/service arrays; does not query an external postal/IndiaPost lookup API.
- **External Email/SMS**: Notifications persist to PostgreSQL in-app; live SMTP and SMS delivery remain paused per project scope.
