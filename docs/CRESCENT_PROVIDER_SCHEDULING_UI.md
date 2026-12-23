# Crescent — Provider Availability, Staff Scheduling & Booking Calendar UI

**Repository:** `https://github.com/mokal2002/newcres` (`main`)  
**Date:** 2026-12-23  
**Design System:** shadcn/ui (New York), Tailwind CSS v4, Lucide Icons, Light & Dark theme support

---

## 1. Architecture Overview

This upgrade exposes Crescent's existing database-backed scheduling engine (`src/lib/scheduling.ts` + `User` / `StaffMember` / `Service` schema fields from `0001_retention_scheduling_currency`) through intuitive Provider, Staff, and Customer interfaces without duplicating models or bypassing backend authorization.

---

## 2. Implemented Modules & Files

### Backend APIs & Scheduling Engine
- **Multi-Interval Working Hours & Holiday Expansion** (`src/lib/scheduling.ts`):
  - `getIntervalsForDay()` supports both single `{ start, end }` and multi-interval `{ intervals: [{ start, end }, ...] }` per weekday (`mon`–`sun`).
  - `expandHolidayDates()` expands holiday date ranges (`startDate` → `endDate`) into `User.holidayDates`.
- **Provider Availability API** (`src/app/api/provider/availability/route.ts`):
  - `GET /api/provider/availability`: Returns `workingHours`, `holidayEntries` (with range + description metadata), `holidayDates`, `bookingBufferMinutes`, `minBookingNoticeMinutes`, `maxAdvanceBookingDays`, and `timezone`.
  - `PUT /api/provider/availability`: Validates inputs via Zod, checks upcoming active bookings for conflicts, returns `409` `{ requiresConfirmation: true, conflicts }` unless explicitly confirmed, and preserves all existing bookings.
- **Public Service Availability API** (`src/app/api/services/[id]/availability/route.ts`):
  - `GET /api/services/[id]/availability?date=YYYY-MM-DD&durationMinutes=...&staffId=...`: Evaluates provider hours, service hours, holidays, staff leave, staff skill compatibility, existing bookings, buffer minutes, minimum notice, and advance-booking horizon without exposing customer PII.
- **Staff Schedule, Leave & Skills API** (`src/app/api/staff/route.ts`) & **Self-Acceptance Skill Guard** (`src/app/api/bookings/[id]/route.ts`):
  - `PATCH /api/staff` validates provider ownership of `serviceIds`, updates `workingHours`, `leaveDates`, and `serviceIds`, and warns (`409` `requiresConfirmation`) on conflicts with upcoming assigned bookings.
  - `PATCH /api/bookings/[id]` enforces staff leave & service skill compatibility identically for both manual provider assignment (`400`/`409`) and staff self-acceptance of `OFFERED` jobs (`403`/`409`).

### Frontend UI Components
- **Provider Dashboard Sidebar** (`src/components/dashboard/dashboard-shell.tsx`):
  - Added **Scheduling Calendar** (`calendar`) and **Availability & Hours** (`availability`) tabs for `PROVIDER` accounts.
- **Business Availability & Working Hours** (`src/components/dashboard/availability-panel.tsx`):
  - Weekly Mon–Sun toggles, multi-interval shift/break splits, "Copy Mon to Tue–Fri", single/range holiday manager with edit/delete, booking rules (`bookingBufferMinutes`, `minBookingNoticeMinutes`, `maxAdvanceBookingDays`, `timezone`), and conflict confirmation dialog.
- **Provider Scheduling Calendar** (`src/components/dashboard/provider-calendar-panel.tsx`):
  - Day and Week views, Prev/Today/Next navigation, filters by Staff, Service, and Status, holiday indicators, and booking detail/action dialog (Approve, Start Job, Complete, Assign Staff, Cancel) backed by `PATCH /api/bookings/[id]`.
- **Staff Schedule & Skills Dialog** (`src/components/dashboard/staff-panel.tsx`):
  - Per-staff **Schedule & Skills** dialog for configuring qualified services (`serviceIds`), Mon–Sun working hours, leave dates, and conflict confirmation.
- **Customer Booking Widget** (`src/components/booking-widget.tsx`):
  - Queries `/api/services/[id]/availability` dynamically on date, duration, and staff selection; disables unavailable slots with clear reasons, displays holiday banners, and disables on-leave staff options.
