# Crescent Customer Saved Address Book & Booking Details Architecture

**Phase:** C3 — Customer Experience, Saved Addresses & Workflow Polish  
**Date:** 2026-12-26  
**Migration:** `0007_customer_saved_addresses`

---

## 1. Database Schema & Migration (`0007_customer_saved_addresses`)

### `CustomerAddress` Model (`prisma/schema.prisma`)
- `id`: `String @id @default(cuid())`
- `userId`: `String` (`User @relation(fields: [userId], references: [id], onDelete: Cascade)`)
- `label`: `String @default("Home")` (`Home`, `Work`, `Other`)
- `recipientName`, `phone`, `houseNumber`, `building`, `street`, `landmark`, `city`, `state`, `country` (`"India"`), `pinCode`, `instructions`
- `isDefault`: `Boolean @default(false)`
- Indexes: `@@index([userId, isDefault])`, `@@index([userId, createdAt])`
- Partial unique index in PostgreSQL:
  ```sql
  CREATE UNIQUE INDEX "CustomerAddress_one_default_per_user"
  ON "CustomerAddress"("userId") WHERE "isDefault" = true;
  ```
  Guarantees at most one default saved address per user at the database level.

### `Booking` Snapshot Fields
- `savedAddressId`: `String?` (nullable traceability ID; no cascading FK so deleting a `CustomerAddress` never affects historical bookings)
- `addressSnapshot`: `Json?` (immutable snapshot `{ id, label, recipientName, phone, houseNumber, building, street, landmark, city, state, country, pinCode, instructions, formatted }` captured at booking creation alongside `serviceAddress` and `servicePinCode`)
- Backward compatibility: Existing `User.address`, `User.city`, `User.country` profile fields are preserved untouched.

---

## 2. API Endpoints

### `GET /api/addresses` & `POST /api/addresses`
- Auth: `requireAuth()` (authenticated user's own addresses only).
- `POST` validates Indian PIN codes (`^[1-9][0-9]{5}$`) via `customerAddressSchema` (`src/lib/validations.ts`).
- Runs inside `prisma.$transaction`: auto-defaults the user's first address (`existingCount === 0`) and clears prior `isDefault` when creating a new default address.

### `PATCH /api/addresses/[id]` & `DELETE /api/addresses/[id]`
- Ownership check: verifies `existing.userId === user.id`, returning `404` for missing or cross-user IDOR attempts.
- `PATCH` atomically clears other `isDefault` flags in `prisma.$transaction` when promoting an address to default.
- `DELETE` atomically deletes the address and promotes the most recent remaining address to `isDefault: true` if the deleted address was default.

### `POST /api/bookings` (`src/app/api/bookings/route.ts`)
- Accepts optional `savedAddressId`.
- Verifies `savedAddr.userId === user.id` (`404` otherwise), formats `serviceAddress` via `formatCustomerAddress()` (`src/lib/address.ts`), copies `savedAddr.pinCode` into `servicePinCode`, validates against `isServiceAvailableInPinCode()`, and persists `addressSnapshot`.

### `GET /api/bookings/[id]` (`src/app/api/bookings/[id]/route.ts`)
- Role-aware access control:
  - Allowed: booking `customerId`, `providerId`, `ADMIN`/`SUPER_ADMIN`, assigned active `STAFF`, or active `STAFF` of the same provider when `staffAssignmentStatus === "OFFERED"`.
  - Cross-customer, cross-provider, and unassigned staff receive `403 Forbidden`; unauthenticated receives `401`; missing booking receives `404`.
- Offered-staff privacy masking:
  - Before an offered job is accepted, `customer.email`, `customer.phone`, `customer.avatarUrl`, and `serviceAddress` are masked (`null`), while `servicePinCode` remains visible for area eligibility.
- Also returns relevant user `notifications` matching the booking number and `accessContext`.

---

## 3. UI Components

- `src/components/dashboard/saved-addresses-panel.tsx`: Reusable `AddressFormDialog` and `SavedAddressesPanel` (rendered in `ProfilePanel`) with empty state, add/edit/set-default/delete confirmation.
- `src/components/booking-widget.tsx`: Loads `/api/addresses`, highlights the default address, validates the selected PIN against `effectivePinCodes`, allows inline `+ Add New` address creation without leaving the booking flow, and supports one-time manual address fallback.
- `src/components/dashboard/bookings-panel.tsx`: Responsive mobile card layout (`md:hidden`) + clean 6-column desktop/tablet table (`hidden md:block`) without clipped badges or duplicated buttons, plus a role-aware Booking Details modal powered by `GET /api/bookings/[id]`.
- `src/components/dashboard/wallet-panel.tsx`: Wrapped `<Table>` in `overflow-x-auto`.
