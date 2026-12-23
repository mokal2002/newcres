import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Prisma, PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const BASE = process.env.QA_BASE_URL || "http://localhost:3000";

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
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: QA_PASS }),
  });
  assert.equal(res.status, 200, `Login failed for ${email}`);
  const cookie = res.headers.get("set-cookie")?.split(";")[0] || "";
  const data = await res.json();
  return { cookie, user: data.user as { id: string; email: string; role: string } };
}

async function main() {
  const createdBookingIds: string[] = [];
  const createdNotifUserIds: string[] = [];

  try {
    const cust1 = await login("qa-customer-1@crescent.local");
    const cust2 = await login("qa-customer-2@crescent.local");
    const provA = await login("qa-provider-a@crescent.local");
    const staffA1 = await login("qa-staff-a1@crescent.local");
    const staffA2 = await login("qa-staff-a2@crescent.local");

    const svcClean = await prisma.service.findUniqueOrThrow({
      where: { slug: "qa-deep-clean-service" },
    });
    const svcPlumb = await prisma.service.findUniqueOrThrow({
      where: { slug: "qa-plumbing-check-mumbai" },
    });
    const staffRecA1 = await prisma.staffMember.findFirstOrThrow({
      where: { userId: staffA1.user.id },
    });
    const staffRecA2 = await prisma.staffMember.findFirstOrThrow({
      where: { userId: staffA2.user.id },
    });

    const futureDate = new Date(Date.now() + 45 * 86_400_000).toISOString().slice(0, 10);
    const futureDate2 = new Date(Date.now() + 46 * 86_400_000).toISOString().slice(0, 10);
    const pastDate = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);

    // 1. Reject past booking date
    const pastRes = await fetch(`${BASE}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust1.cookie },
      body: JSON.stringify({
        serviceId: svcClean.id,
        startDate: pastDate,
        timeSlot: "10:00 AM",
        servicePinCode: "400001",
      }),
    });
    assert.equal(pastRes.status, 400, "Past booking date must be rejected with 400");
    pass("Past booking date rejected (400)");

    // 2. Time-range overlap across different string formats (10:00 AM 120m vs 11:00)
    const b1Res = await fetch(`${BASE}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust1.cookie },
      body: JSON.stringify({
        serviceId: svcClean.id,
        startDate: futureDate,
        timeSlot: "10:00 AM",
        servicePinCode: "400001",
      }),
    });
    assert.equal(b1Res.status, 201);
    const b1 = (await b1Res.json()).booking;
    createdBookingIds.push(b1.id);

    const overlapRes = await fetch(`${BASE}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust2.cookie },
      body: JSON.stringify({
        serviceId: svcClean.id,
        startDate: futureDate,
        timeSlot: "11:00",
        servicePinCode: "400001",
      }),
    });
    assert.equal(overlapRes.status, 409, "Overlapping time window (11:00 during 10:00-12:00) must return 409");
    pass("Overlapping time-range detection blocks different slot string (409)");

    // 3. Simultaneous multi-staff bookings on same service + exact same time
    const beforeNotifs = await prisma.notification.count({ where: { userId: staffA2.user.id } });
    const s1Res = await fetch(`${BASE}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust1.cookie },
      body: JSON.stringify({
        serviceId: svcClean.id,
        startDate: futureDate,
        timeSlot: "02:00 PM",
        staffId: staffRecA1.id,
        servicePinCode: "400001",
      }),
    });
    assert.equal(s1Res.status, 201);
    const s1 = (await s1Res.json()).booking;
    createdBookingIds.push(s1.id);

    const s2Res = await fetch(`${BASE}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust2.cookie },
      body: JSON.stringify({
        serviceId: svcClean.id,
        startDate: futureDate,
        timeSlot: "02:00 PM",
        staffId: staffRecA2.id,
        servicePinCode: "400001",
      }),
    });
    assert.equal(s2Res.status, 201, "Different staff members can work simultaneously");
    const s2 = (await s2Res.json()).booking;
    createdBookingIds.push(s2.id);
    pass("Two different staff members can work simultaneously on same service/slot");

    // 4. Duplicate staff notification check (must be +1, not +2)
    const afterNotifs = await prisma.notification.count({ where: { userId: staffA2.user.id } });
    assert.equal(afterNotifs - beforeNotifs, 1, "Assigned staff must receive exactly 1 notification, not 2");
    createdNotifUserIds.push(staffA2.user.id);
    pass("Staff receives exactly 1 notification on booking creation (duplicate fixed)");

    // 5. Staff double-booking prevention across services
    const staffConflictRes = await fetch(`${BASE}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust2.cookie },
      body: JSON.stringify({
        serviceId: svcPlumb.id,
        startDate: futureDate,
        timeSlot: "02:30 PM",
        staffId: staffRecA1.id,
        servicePinCode: "400001",
      }),
    });
    assert.equal(staffConflictRes.status, 409, "Same staff cannot be double-booked across services");
    pass("Staff double-booking across services blocked (409)");

    // 6. Offered staff privacy check (no customer email/phone/street address before acceptance)
    const offerRes = await fetch(`${BASE}/api/bookings/${b1.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: provA.cookie },
      body: JSON.stringify({ staffOfferAction: "OFFER" }),
    });
    assert.equal(offerRes.status, 200);

    const staffListRes = await fetch(`${BASE}/api/bookings`, {
      headers: { Cookie: staffA1.cookie },
    });
    const staffBookings = (await staffListRes.json()).bookings || [];
    const offeredView = staffBookings.find((b: { id: string }) => b.id === b1.id);
    assert.ok(offeredView, "Offered booking visible to provider staff");
    assert.equal(offeredView.customer.email, "", "Offered staff must not see customer email");
    assert.equal(offeredView.customer.phone, null, "Offered staff must not see customer phone");
    assert.equal(offeredView.serviceAddress, null, "Offered staff must not see street address before acceptance");
    pass("Offered staff customer privacy enforced (email/phone/address redacted)");

    // 7. Reschedule to past rejected + free slot updates endDate
    const resPast = await fetch(`${BASE}/api/bookings/${b1.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cust1.cookie },
      body: JSON.stringify({ startDate: pastDate, timeSlot: "09:00 AM" }),
    });
    assert.equal(resPast.status, 400);

    const resOk = await fetch(`${BASE}/api/bookings/${b1.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cust1.cookie },
      body: JSON.stringify({ startDate: futureDate2, timeSlot: "09:00 AM" }),
    });
    assert.equal(resOk.status, 200);
    const updatedB1 = (await resOk.json()).booking;
    assert.ok(new Date(updatedB1.endDate).getTime() > new Date(updatedB1.startDate).getTime());
    pass("Reschedule rejects past date and updates endDate cleanly");

    // 8. Verified booking review check
    const fakeRev = await fetch(`${BASE}/api/reviews`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust2.cookie },
      body: JSON.stringify({
        serviceId: svcClean.id,
        rating: 5,
        comment: "Trying to review without completing a booking",
      }),
    });
    assert.equal(fakeRev.status, 403, "Unbooked customer review must be rejected with 403");

    const selfRev = await fetch(`${BASE}/api/reviews`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: provA.cookie },
      body: JSON.stringify({
        serviceId: svcClean.id,
        rating: 5,
        comment: "Provider self review attempt",
      }),
    });
    assert.equal(selfRev.status, 403, "Provider self-review must be rejected with 403");
    pass("Verified booking review rule enforced (403 for unbooked customer & self-review)");

    // 9. Phase 4 Scheduling Rules: holidayDates, workingHours, staff leaveDates, skill serviceIds, bufferMinutes
    const holidayDate = new Date(Date.now() + 50 * 86_400_000).toISOString().slice(0, 10);
    const workDate = new Date(Date.now() + 51 * 86_400_000).toISOString().slice(0, 10);
    const weekdayKey = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][new Date(workDate).getDay()];

    await prisma.user.update({
      where: { id: provA.user.id },
      data: {
        holidayDates: [holidayDate],
        bookingBufferMinutes: 30,
        workingHours: { [weekdayKey]: { enabled: true, start: "09:00 AM", end: "05:00 PM" } },
      },
    });
    await prisma.staffMember.update({
      where: { id: staffRecA1.id },
      data: { leaveDates: [workDate], serviceIds: [svcClean.id] },
    });

    try {
      const holRes = await fetch(`${BASE}/api/bookings`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cust1.cookie },
        body: JSON.stringify({ serviceId: svcClean.id, startDate: holidayDate, timeSlot: "10:00 AM", servicePinCode: "400001" }),
      });
      assert.equal(holRes.status, 400, "Provider holiday date must reject booking (400)");

      const outHoursRes = await fetch(`${BASE}/api/bookings`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cust1.cookie },
        body: JSON.stringify({ serviceId: svcClean.id, startDate: workDate, timeSlot: "06:00 PM", servicePinCode: "400001" }),
      });
      assert.equal(outHoursRes.status, 400, "Booking outside provider working hours must be rejected (400)");

      const leaveRes = await fetch(`${BASE}/api/bookings`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cust1.cookie },
        body: JSON.stringify({ serviceId: svcClean.id, startDate: workDate, timeSlot: "10:00 AM", staffId: staffRecA1.id, servicePinCode: "400001" }),
      });
      assert.equal(leaveRes.status, 409, "Staff on leave must reject booking (409)");

      const skillRes = await fetch(`${BASE}/api/bookings`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cust1.cookie },
        body: JSON.stringify({ serviceId: svcPlumb.id, startDate: futureDate2, timeSlot: "04:00 PM", staffId: staffRecA1.id, servicePinCode: "400001" }),
      });
      assert.equal(skillRes.status, 400, "Unqualified staff skill must reject booking (400)");

      // Buffer test: b1 is at futureDate2 09:00 AM (90m -> ends 10:30 AM); 10:45 AM is within 30m buffer
      const bufRes = await fetch(`${BASE}/api/bookings`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cust2.cookie },
        body: JSON.stringify({ serviceId: svcClean.id, startDate: futureDate2, timeSlot: "10:45 AM", servicePinCode: "400001" }),
      });
      if (bufRes.status === 201) {
        const bj = await bufRes.json();
        createdBookingIds.push(bj.booking.id);
      }
      assert.equal(bufRes.status, 409, "Booking inside 30-min buffer must be rejected (409)");
    } finally {
      await prisma.user.update({
        where: { id: provA.user.id },
        data: { holidayDates: [], bookingBufferMinutes: 0, workingHours: Prisma.DbNull },
      });
      await prisma.staffMember.update({
        where: { id: staffRecA1.id },
        data: { leaveDates: [], serviceIds: [] },
      });
    }
    pass("Phase 4 scheduling rules (holidays, working hours, staff leave, skill check, buffer) verified");

    // 10. Phase 2 Retention & Phase 5 Currency Snapshot
    const delSvcRes = await fetch(`${BASE}/api/services/${svcClean.id}`, {
      method: "DELETE",
      headers: { Cookie: provA.cookie },
    });
    assert.equal(delSvcRes.status, 200);
    const delSvcJson = await delSvcRes.json();
    assert.equal(delSvcJson.archived, true, "Service with bookings must archive instead of hard-deleting");
    await prisma.service.update({ where: { id: svcClean.id }, data: { status: "PUBLISHED" } });

    const b1Db = await prisma.booking.findUniqueOrThrow({ where: { id: b1.id } });
    assert.equal(b1Db.currency, "INR");
    assert.equal(Number(b1Db.unitPrice), Number(svcClean.price));
    pass("Phase 2 archive-on-delete retention & Phase 5 currency/unitPrice snapshot verified");

    console.log("\nINDUSTRY AUDIT VERIFICATION SUMMARY: All 10 targeted checks passed.");
  } finally {
    if (createdBookingIds.length > 0) {
      await prisma.notification.deleteMany({
        where: {
          OR: [
            { body: { contains: "TS-" }, createdAt: { gte: new Date(Date.now() - 120_000) } },
            ...(createdNotifUserIds.length > 0
              ? [{ userId: { in: createdNotifUserIds }, createdAt: { gte: new Date(Date.now() - 120_000) } }]
              : []),
          ],
        },
      });
      await prisma.booking.deleteMany({ where: { id: { in: createdBookingIds } } });
    }
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
