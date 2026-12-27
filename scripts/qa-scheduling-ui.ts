import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Prisma, PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const BASE = process.env.QA_BASE_URL || "http://localhost:3000";
const ORIGIN = new URL(BASE).origin;

function loadQaPassword(): string {
  if (process.env.QA_SEED_PASSWORD) return process.env.QA_SEED_PASSWORD;
  const envPath = path.resolve(process.cwd(), ".env");
  if (fs.existsSync(envPath)) {
    const m = fs.readFileSync(envPath, "utf8").match(/^QA_SEED_PASSWORD=(?:"([^"]*)"|'([^']*)'|([^\r\n]*))/m);
    const val = (m?.[1] ?? m?.[2] ?? m?.[3] ?? "").trim();
    if (val) return val;
  }
  throw new Error("QA_SEED_PASSWORD is required");
}

const QA_PASS = loadQaPassword();
const pass = (msg: string) => console.log(`[PASS] ${msg}`);

async function login(email: string) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN },
    body: JSON.stringify({ email, password: QA_PASS }),
  });
  assert.equal(res.status, 200, `Login failed for ${email}`);
  const cookie = res.headers.get("set-cookie")?.split(";")[0] || "";
  const data = await res.json();
  return { cookie, user: data.user as { id: string; email: string; role: string } };
}

async function main() {
  const createdBookingIds: string[] = [];
  const provA = await login("qa-provider-a@crescent.local");
  const provB = await login("qa-provider-b@crescent.local");
  const staffA1 = await login("qa-staff-a1@crescent.local");
  const cust1 = await login("qa-customer-1@crescent.local");

  const svcClean = await prisma.service.findUniqueOrThrow({ where: { slug: "qa-deep-clean-service" } });
  const svcPlumb = await prisma.service.findUniqueOrThrow({ where: { slug: "qa-plumbing-check-mumbai" } });
  const staffRecA1 = await prisma.staffMember.findFirstOrThrow({ where: { userId: staffA1.user.id } });

  try {
    // 1. Provider A configures multi-interval weekly hours, disabled Sunday, holidays, and rules
    const holDate = new Date(Date.now() + 38 * 86_400_000).toISOString().slice(0, 10);
    const holEnd = new Date(Date.now() + 39 * 86_400_000).toISOString().slice(0, 10);
    const workDate = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
    const dayKey = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][new Date(`${workDate}T00:00:00`).getDay()];

    const putAvail = await fetch(`${BASE}/api/provider/availability`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: provA.cookie },
      body: JSON.stringify({
        workingHours: {
          [dayKey]: {
            enabled: true,
            intervals: [
              { start: "09:00 AM", end: "01:00 PM" },
              { start: "02:00 PM", end: "05:00 PM" },
            ],
          },
          sun: { enabled: false, intervals: [] },
        },
        holidayEntries: [{ id: "h1", startDate: holDate, endDate: holEnd, description: "Annual Break" }],
        bookingBufferMinutes: 15,
        minBookingNoticeMinutes: 60,
        maxAdvanceBookingDays: 90,
        timezone: "Asia/Kolkata",
        confirmConflicts: true,
      }),
    });
    assert.equal(putAvail.status, 200);
    const getAvail = await fetch(`${BASE}/api/provider/availability`, { headers: { Cookie: provA.cookie } });
    const availJson = await getAvail.json();
    assert.ok(availJson.availability.holidayDates.includes(holDate));
    assert.ok(availJson.availability.holidayDates.includes(holEnd));
    pass("Provider edits multi-interval weekly hours, disables day, and manages holiday range");

    // 2. Provider B cannot modify Provider A's staff schedule (403)
    const crossStaffPatch = await fetch(`${BASE}/api/staff`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: provB.cookie },
      body: JSON.stringify({ id: staffRecA1.id, leaveDates: [workDate] }),
    });
    assert.equal(crossStaffPatch.status, 403);
    pass("Provider B blocked from modifying Provider A's staff schedule (403)");

    // 3. Staff A1 availability, leave date, and skill restriction (only svcClean)
    const leaveDate = new Date(Date.now() + 41 * 86_400_000).toISOString().slice(0, 10);
    const staffPatch = await fetch(`${BASE}/api/staff`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: provA.cookie },
      body: JSON.stringify({
        id: staffRecA1.id,
        leaveDates: [leaveDate],
        serviceIds: [svcClean.id],
        confirmConflicts: true,
      }),
    });
    assert.equal(staffPatch.status, 200);
    pass("Staff availability, leave date, and service skills updated cleanly");

    // 4. Availability API reflects holiday & out-of-hours slots accurately
    const holCheck = await (await fetch(`${BASE}/api/services/${svcClean.id}/availability?date=${holDate}`)).json();
    assert.equal(holCheck.isHoliday, true);
    assert.ok(holCheck.slots.every((s: { available: boolean }) => !s.available));

    const workCheck = await (await fetch(`${BASE}/api/services/${svcClean.id}/availability?date=${workDate}`)).json();
    const slot5pm = workCheck.slots.find((s: { timeSlot: string }) => s.timeSlot === "05:00 PM");
    assert.equal(slot5pm.available, false, "05:00 PM exceeds 05:00 PM closing time");
    pass("Customer availability API disables holiday dates and out-of-hours slots");

    // 5. Ineligible staff cannot be assigned manually OR self-accept offered job
    const plumbBookRes = await fetch(`${BASE}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: cust1.cookie },
      body: JSON.stringify({
        serviceId: svcPlumb.id,
        startDate: workDate,
        timeSlot: "02:00 PM",
        servicePinCode: "400001",
      }),
    });
    assert.equal(plumbBookRes.status, 201);
    const plumbBook = (await plumbBookRes.json()).booking;
    createdBookingIds.push(plumbBook.id);

    const badAssign = await fetch(`${BASE}/api/bookings/${plumbBook.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: provA.cookie },
      body: JSON.stringify({ staffId: staffRecA1.id }),
    });
    assert.equal(badAssign.status, 400, "Ineligible staff manual assignment blocked (400)");

    await fetch(`${BASE}/api/bookings/${plumbBook.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: provA.cookie },
      body: JSON.stringify({ staffOfferAction: "OFFER" }),
    });
    const badSelfAccept = await fetch(`${BASE}/api/bookings/${plumbBook.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: staffA1.cookie },
      body: JSON.stringify({ staffAction: "ACCEPT" }),
    });
    assert.equal(badSelfAccept.status, 403, "Ineligible staff self-acceptance blocked (403)");
    pass("Staff skill compatibility enforced on both manual assignment (400) and self-acceptance (403)");

    // 6. Existing booking conflict warning when provider shrinks hours over workDate 02:00 PM
    const conflictSave = await fetch(`${BASE}/api/provider/availability`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: provA.cookie },
      body: JSON.stringify({
        workingHours: {
          [dayKey]: { enabled: false, intervals: [] },
        },
        holidayEntries: [],
        bookingBufferMinutes: 15,
        minBookingNoticeMinutes: 60,
        maxAdvanceBookingDays: 90,
        timezone: "Asia/Kolkata",
      }),
    });
    assert.equal(conflictSave.status, 409);
    const conflictJson = await conflictSave.json();
    assert.equal(conflictJson.requiresConfirmation, true);
    assert.ok(conflictJson.conflicts.some((c: { bookingId: string }) => c.bookingId === plumbBook.id));

    const confirmedSave = await fetch(`${BASE}/api/provider/availability`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: provA.cookie },
      body: JSON.stringify({
        workingHours: {
          [dayKey]: { enabled: false, intervals: [] },
        },
        holidayEntries: [],
        bookingBufferMinutes: 15,
        minBookingNoticeMinutes: 60,
        maxAdvanceBookingDays: 90,
        timezone: "Asia/Kolkata",
        confirmConflicts: true,
      }),
    });
    assert.equal(confirmedSave.status, 200);
    const preserved = await prisma.booking.findUniqueOrThrow({ where: { id: plumbBook.id } });
    assert.equal(preserved.status, plumbBook.status, "Existing booking preserved without silent cancellation");
    pass("Conflicting schedule change warns (409) and preserves existing bookings on explicit confirmation");

    console.log("\nSCHEDULING UI & API QA SUMMARY: All 6 targeted checks passed.");
  } finally {
    await prisma.user.update({
      where: { id: provA.user.id },
      data: { holidayDates: [], bookingBufferMinutes: 0, workingHours: Prisma.DbNull },
    });
    await prisma.staffMember.update({
      where: { id: staffRecA1.id },
      data: { leaveDates: [], serviceIds: [], workingHours: Prisma.DbNull },
    });
    if (createdBookingIds.length > 0) {
      await prisma.booking.deleteMany({ where: { id: { in: createdBookingIds } } });
    }
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
