# Crescent — Phase C3 Manual Browser Acceptance Testing Report

## 1. Environment & Git Commit
- **Repository:** `https://github.com/mokal2002/newcres`
- **Branch / Commit:** `main` at `fda696c` (`ci: isolate qa-customer-experience into Batch 4b`)
- **Application Mode:** Local production build (`npm run start -- --port 3000`) + Notification Outbox Worker (`npm run worker:notifications`)
- **Database:** PostgreSQL 16 (`truelysell` at `localhost:5433`, 8 Prisma migrations applied, schema up to date)
- **Health Check:** `GET /api/health` -> `{"status":"ok","database":"connected"}`

## 2. Browser & Viewport Details
- **Browser:** Chromium (headless Playwright with separate isolated `BrowserContext` per role)
- **Viewports Tested:**
  - Desktop: `1920x1080`, `1440x900`
  - Laptop / Tablet: `1024x768`, `768x1024`
  - Mobile: `390x844`, `360x800`

## 3. Test Account Roles Used
- Customer: `qa-customer-1@crescent.local`
- Provider A: `qa-provider-a@crescent.local`
- Provider B: `qa-provider-b@crescent.local`
- Staff A1: `qa-staff-a1@crescent.local`
- Staff B1: `qa-staff-b1@crescent.local`
- Admin: `qa-admin@crescent.local`
- Super Admin: `qa-superadmin@crescent.local`
*(All passwords loaded via `QA_SEED_PASSWORD` from `.env`; no secrets printed or logged.)*

---

## 4–14. Workflow Acceptance Results

| # | Test Area | Result | Verification Details |
|---|---|---|---|
| 4 | **Home Address Creation** | **PASS** | Added `Home` (`Flat 402, Sea View Towers, Marine Drive, Mumbai, Maharashtra - 400001`) via UI; persisted after full page reload. |
| 5 | **Work Address Creation** | **PASS** | Added `Work` (`Suite 900, Nariman Point, Mumbai, Maharashtra - 400021`) via UI; both addresses persisted after reload. |
| 6 | **Default Address Switching** | **PASS** | Switched default between addresses via UI `Default` button; confirmed exactly 1 `Default` badge after reload and switched default back to `Home`. |
| 7 | **Address Editing** | **PASS** | Edited `Home` street to `Marine Drive Promenade`; confirmed persistence after reload. |
| 8 | **Booking with Saved Address** | **PASS** | Browsed `/services?q=QA+Deep+Clean`, opened Provider A's `QA Deep Clean Service` (PIN `400001`), selected saved `Home` address (`Default` highlighted), chose `2027-01-16` `09:00 AM`, submitted booking **`TS-328541-82X`**, and confirmed address in `My Bookings` -> `Details`. |
| 9 | **Historical Booking Address Snapshot (Edit)** | **PASS** | Edited `Home` to `Flat 888, Edited Malabar Hill Road`; confirmed `Saved Addresses` shows updated text while `TS-328541-82X` `Details` still displays `Flat 402, Sea View Towers, Marine Drive Promenade`. |
| 10 | **Historical Booking Address Snapshot (Delete)** | **PASS** | Deleted `Home` address via UI confirmation dialog; confirmed `Home` removed, `Nariman Point` intact, and `TS-328541-82X` `Details` still displays original `Marine Drive Promenade` snapshot. |
| 11 | **Provider A Booking Details & Table** | **PASS** | Logged into separate Provider A context at `1440x900`; `Client Bookings` table unclipped with `Status` badge and `Actions` visible; `TS-328541-82X` `Details` showed customer, service, reference, schedule, complete address, PIN `400001`, price (`₹1,200.00`), `UNPAID` / `PENDING`, and history after reload. |
| 12 | **Staff Assignment & Privacy** | **PASS** | Before assignment, `TS-328541-82X` was invisible to Staff A1. Provider A assigned `QA Staff A1` via UI dropdown; Staff A1 reloaded, saw the job, clicked `Accept Job`, and viewed permitted booking details. |
| 13 | **Cross-Provider Isolation** | **PASS** | Separate `Staff B1` and `Provider B` contexts confirmed `TS-328541-82X` is completely absent from their dashboards. |
| 14 | **Admin & Super Admin Access** | **PASS** | Separate `Admin` and `Super Admin` contexts navigated to `/admin/bookings` and confirmed `TS-328541-82X` is visible for administrative oversight. |

---

## 15–17. Theme, Responsive & Error Monitoring Results

- **15. Light / Dark Themes:** **PASS** — Verified Light and Dark theme toggling on Provider Dashboard (`1440x900`) and Customer Dashboard.
- **16. Responsive Layouts:** **PASS** — Verified `1920x1080`, `1440x900`, `1024x768`, `768x1024`, `390x844`, and `360x800` on Customer and Provider dashboards with **0 horizontal page overflow** and **0 broken images**.
- **17. Console & Network Errors:** **PASS** — **0** browser `console.error` events, **0** unhandled `pageerror` exceptions, and **0** HTTP `5xx` responses across all 7 role contexts.

---

## 18. Screenshot Evidence (`c3-manual-screenshots/`)

- `01-customer-home-address.png` — Customer `Saved Addresses` with newly created `Home` address after reload.
- `02-customer-home-and-work.png` — Customer `Saved Addresses` with both `Home` (`Default`) and `Work`.
- `03-booking-widget-saved-address.png` — `BookingWidget` on `QA Deep Clean Service` with saved address selector and PIN `400001`.
- `04-customer-booking-details.png` — Customer `Booking Details — TS-328541-82X` showing original `Marine Drive Promenade` address.
- `05-booking-snapshot-after-edit.png` — `TS-328541-82X` retaining original address after editing `Home`.
- `06-booking-snapshot-after-delete.png` — `TS-328541-82X` retaining original address after deleting `Home`.
- `07-provider-booking-details.png` — Provider A `Client Bookings` (`1440x900`, unclipped) and `Booking Details — TS-328541-82X`.
- `08-staff-a1-accepted-job.png` — Staff A1 accepted job details.
- `09-admin-bookings-oversight.png` — Admin `/admin/bookings` showing `TS-328541-82X`.
- `10-responsive-mobile-390.png` — Customer Dashboard mobile (`390x844`).
- `11-provider-dark-1440.png` — Provider Dashboard Dark theme (`1440x900`).

---

## 19. Defects & Observations

- **P0 / P1 Blockers:** **0** found.
- **P2 (Visual Contrast on Mobile Tabs — `10-responsive-mobile-390.png`):** On `390x844` mobile, the active `TabsTrigger` in `DashboardShell` displays muted text over a semi-transparent primary/gradient fill, reducing label contrast compared to desktop. *Recommended fix:* Ensure `data-[state=active]:text-primary-foreground` and solid `data-[state=active]:bg-primary` apply consistently in the horizontal mobile `TabsList`.

---

## 20. Cleanup Confirmation

- Cancelled test booking `TS-328541-82X` via Customer UI (`Unpaid` / no financial records created) and removed the temporary `TS-328541-82X` booking row and temporary `Home`/`Work` addresses created for `qa-customer-1@crescent.local`.
- Preserved all existing seeded `@crescent.local` accounts, bookings, and financial records.
- Closed all 7 isolated browser contexts cleanly.
