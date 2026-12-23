# Crescent — Staff Assignment Workflow Report

**Date**: 2026-12-23  
**Workflows Covered**: **Workflow A (Manual Provider Assignment)** & **Workflow B (Staff Self-Acceptance / "Offer to My Staff")**  
**Classifications**: `VERIFIED` | `VERIFIED WITH LIMITATIONS` | `NOT VERIFIED` | `FAILED`

---

## 1. Workflow Verification Summary

| Workflow / Control | Status | Verification Evidence |
|---|---|---|
| **Workflow A — Manual Provider Assignment** | **VERIFIED** | Automated API (`scripts/qa-multi-provider-isolation.ts`) + Live Browser Demo (`TS-921530-B61`: Customer `qa-customer-3` booked -> Provider `qa-provider-1` assigned `QA Staff 1` -> Staff `qa-staff-1` accepted via `Pending Acceptance` -> `ACCEPTED`) |
| **Workflow A — Staff Rejection & Provider Reassignment** | **VERIFIED** | `QA Staff A1` rejected (`REJECTED` + reason, `staffId: null`) -> Provider notified -> Provider reassigned `QA Staff A2` -> `QA Staff A2` accepted (`ACCEPTED`) |
| **Workflow B — "Offer to My Staff" & Cancellation** | **VERIFIED** | Provider clicked `Offer to My Staff` (`OFFERED`, `Cancel Offer` toggle); all active staff under that provider notified |
| **Workflow B — Atomic Concurrent Self-Acceptance** | **VERIFIED** | `Promise.all` concurrent accept by `Staff B1` & `Staff B2` yielded `[200, 409]` via `pg_advisory_xact_lock` + conditional `updateMany` |
| **Workflow B — Live Browser Staff Claim** | **VERIFIED** | Live Browser Demo (`TS-007131-L8J`: Customer `qa-customer-4` booked -> Provider `qa-provider-1` clicked `Offer to My Staff` -> Staff `qa-staff-2` opened `Available Job Offers` and clicked `Accept Offer` -> `My Active Jobs`, `ACCEPTED`) |
| **Cross-Provider Staff Isolation** | **VERIFIED** | Provider A's staff (`Staff A1`) cannot view (`GET /api/bookings`) or accept (`403`) Provider B's `OFFERED` jobs; inactive staff cannot be assigned (`400`) |
| **Assignment State & Payment Integrity** | **VERIFIED** | `staffAssignmentStatus` (`NONE` \| `PENDING` \| `OFFERED` \| `ACCEPTED` \| `REJECTED`) transitions cleanly without altering `paymentStatus`; full `statusHistory` persisted |

---

## 2. Live Browser Demonstration Summary

- **Browser Console Errors**: `0`
- **Unexpected HTTP >= 400 Errors**: `0`
- **Host-Verified Origin**: `http://localhost:3000`
