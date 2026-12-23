# Crescent — Provider Ownership, Staff Management & Service Booking Operations Implementation

**Date**: 2026-12-23  
**Baseline**: `da2dad8` (building on v1 freeze `eacdd19`)

---

## 1. Database & Schema Changes (`prisma/schema.prisma`)

- `User`: added `servicePinCodes String[] @default([])` for provider-level Indian postal PIN code coverage.
- `Service`: added `servicePinCodes String[] @default([])` and `inheritProviderPinCodes Boolean @default(true)` for per-service PIN code inheritance or restriction.
- `StaffMember`: added `@@index([providerId])` and `@@index([userId])`.
- `Booking`: added `serviceAddress`, `servicePinCode`, `staffAssignmentStatus` (`NONE` | `PENDING` | `ACCEPTED` | `REJECTED`), `staffRejectionReason`, and `statusHistory` (`Json`).
- Synced non-destructively via `npx prisma db push`.

---

## 2. Backend & Security Controls

1. **Provider-Owned Services (`src/app/api/services/route.ts`, `src/app/api/services/[id]/route.ts`, `src/lib/validations.ts`)**
   - `POST /api/services` unconditionally sets `providerId: user.id` (spoofed `providerId` values are ignored).
   - `GET /api/services?scope=mine` returns all statuses (`DRAFT`, `PENDING`, `PUBLISHED`, `ARCHIVED`) scoped to the authenticated provider's `id`.
   - `GET /api/services/[id]` returns `404` for unpublished services unless requested by the owning provider or `ADMIN`/`SUPER_ADMIN`.
   - Added `serviceUpdateSchema` (without `.default()` overrides) so partial `PATCH` updates never wipe `servicePinCodes` or `inheritProviderPinCodes`.

2. **Staff Management (`src/app/api/staff/route.ts`, `src/components/dashboard/staff-panel.tsx`)**
   - Full `GET` (search, active filter, pending/completed job counts), `POST` (transaction-safe `User` + `StaffMember` creation), `PATCH` (edit `name`, `phone`, `role`, `isActive` synced with `User.isActive`), and `DELETE` (unassigns non-terminal bookings).
   - Enforces `providerId === user.id` on all staff mutations (`403` on cross-provider attempts).

3. **Booking Ownership & Staff Acceptance (`src/app/api/bookings/route.ts`, `src/app/api/bookings/[id]/route.ts`)**
   - Booking `providerId` is always derived from `service.providerId`.
   - Assigning `staffId` validates `staff.providerId === booking.providerId` and `staff.isActive === true`, sets `staffAssignmentStatus: "PENDING"`, records `statusHistory`, and notifies both the assigned staff member and customer.
   - `STAFF` can perform `staffAction: "ACCEPT" | "REJECT"` using an atomic conditional `updateMany` transaction guard: `ACCEPT` sets `ACCEPTED` without changing `paymentStatus`; `REJECT` unassigns `staffId` (`REJECTED`) with an optional reason and notifies the provider.

4. **Indian PIN Code Service Areas (`src/lib/pincode.ts`, `src/app/api/auth/me/route.ts`, `src/app/services/page.tsx`)**
   - Validates 6-digit Indian PIN codes (`^[1-9][0-9]{5}$`).
   - Enforces PIN code availability on `/api/services?pinCode=...`, `/services?pinCode=...`, and `POST`/`PATCH /api/bookings`.
   - Existing bookings remain intact even if a provider later updates their `servicePinCodes`.

5. **Admin & Super Admin Provider Oversight (`src/app/api/admin/providers/[id]/route.ts`, `src/app/admin/providers/[id]/page.tsx`)**
   - Added complete provider inspection view (profile, verification, services, PIN codes, staff, bookings, reviews, payouts, financial summary, and audit logs) with zero credential exposure.
