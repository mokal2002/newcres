import fs from "node:fs";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const BASE = process.env.QA_BASE_URL || process.env.BASE_URL || "http://localhost:3000";
const ORIGIN = new URL(BASE).origin;

async function login(email: string, password = (process.env.QA_SEED_PASSWORD || (() => { const m = fs.existsSync(".env") ? fs.readFileSync(".env", "utf8").match(/^QA_SEED_PASSWORD="?([^"\r\n]+)"?/m) : null; return m ? m[1] : ""; })())) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN },
    body: JSON.stringify({ email, password }),
  });
  const sc = res.headers.get("set-cookie") || "";
  const m = sc.match(/crescent_session=[^;]+/);
  return { status: res.status, cookie: m ? m[0] : "", json: await res.json() };
}

async function findCommonAvailableSlot(
  serviceId: string,
  staffIds: string[],
  startOffsetDays = 5,
  maxDays = 85
) {
  for (let offset = startOffsetDays; offset < startOffsetDays + maxDays; offset++) {
    const date = new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    const perStaffMaps: Map<string, boolean>[] = [];
    for (const sid of staffIds) {
      const res = await fetch(
        `${BASE}/api/services/${serviceId}/availability?date=${date}&staffId=${encodeURIComponent(sid)}`
      );
      if (!res.ok) break;
      const json = (await res.json()) as { slots?: { timeSlot?: string; available?: boolean }[] };
      const map = new Map<string, boolean>();
      for (const slot of json.slots ?? []) {
        if (slot.timeSlot) map.set(slot.timeSlot, Boolean(slot.available));
      }
      perStaffMaps.push(map);
    }
    if (perStaffMaps.length !== staffIds.length || perStaffMaps.length === 0) continue;
    for (const [slot, ok] of perStaffMaps[0].entries()) {
      if (ok && perStaffMaps.every((m) => m.get(slot) === true)) {
        return { date, timeSlot: slot };
      }
    }
  }
  throw new Error(
    `No common available slot found for service ${serviceId} and staff [${staffIds.join(", ")}] within ${maxDays} days.`
  );
}

async function main() {
  const createdBookingIds: string[] = [];
  const createdServiceIds: string[] = [];
  const createdStaffIds: string[] = [];
  const createdStaffUserIds: string[] = [];
  try {
  let passed = 0;
  const pass = (msg: string) => {
    passed += 1;
    console.log(`[PASS] ${msg}`);
  };

  // Use existing seeded QA accounts + create 2 staff for Provider B via API
  const provA = await login("qa-provider-a@crescent.local");
  const provB = await login("qa-provider-b@crescent.local");
  const staffA1 = await login("qa-staff-a1@crescent.local");
  const staffA2 = await login("qa-staff-a2@crescent.local");
  const cust1 = await login("qa-customer-1@crescent.local");
  const cust2 = await login("qa-customer-2@crescent.local");
  const admin = await login("qa-admin@crescent.local");

  for (const [label, s] of [
    ["provA", provA],
    ["provB", provB],
    ["staffA1", staffA1],
    ["staffA2", staffA2],
    ["cust1", cust1],
    ["cust2", cust2],
    ["admin", admin],
  ] as const) {
    assert.equal(s.status, 200, `${label} login must succeed (got ${s.status})`);
  }

  // Create Staff B1 and B2 under Provider B via POST /api/staff
  const b1Email = `qa-staff-b1-${Date.now()}@crescent.local`;
  const b2Email = `qa-staff-b2-${Date.now()}@crescent.local`;
  const sb1Create = await fetch(`${BASE}/api/staff`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: provB.cookie },
    body: JSON.stringify({ name: "Staff B1", email: b1Email, role: "Plumber", password: (process.env.QA_SEED_PASSWORD || (() => { const m = fs.existsSync(".env") ? fs.readFileSync(".env", "utf8").match(/^QA_SEED_PASSWORD="?([^"\r\n]+)"?/m) : null; return m ? m[1] : ""; })()) }),
  });
  const sb2Create = await fetch(`${BASE}/api/staff`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: provB.cookie },
    body: JSON.stringify({ name: "Staff B2", email: b2Email, role: "Electrician", password: (process.env.QA_SEED_PASSWORD || (() => { const m = fs.existsSync(".env") ? fs.readFileSync(".env", "utf8").match(/^QA_SEED_PASSWORD="?([^"\r\n]+)"?/m) : null; return m ? m[1] : ""; })()) }),
  });
  assert.equal(sb1Create.status, 201);
  assert.equal(sb2Create.status, 201);
  const staffB1Rec = (await sb1Create.json()).member;
  const staffB2Rec = (await sb2Create.json()).member;
  createdStaffIds.push(staffB1Rec.id, staffB2Rec.id);
  if (staffB1Rec.userId) createdStaffUserIds.push(staffB1Rec.userId);
  if (staffB2Rec.userId) createdStaffUserIds.push(staffB2Rec.userId);

  const staffB1 = await login(b1Email);
  const staffB2 = await login(b2Email);
  assert.equal(staffB1.status, 200);
  assert.equal(staffB2.status, 200);
  pass("Provider A and Provider B each have 2 active staff accounts");

  // Setup services & PIN codes
  const cat = await prisma.category.findFirst({ where: { isActive: true } });
  assert.ok(cat);

  const svcARes = await fetch(`${BASE}/api/services`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: provA.cookie },
    body: JSON.stringify({
      title: `Provider A Service ${Date.now()}`,
      description: "Provider A exclusive service in Mumbai 400001.",
      price: 550,
      categoryId: cat.id,
      inheritProviderPinCodes: false,
      servicePinCodes: ["400001"],
    }),
  });
  const svcBRes = await fetch(`${BASE}/api/services`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: provB.cookie },
    body: JSON.stringify({
      title: `Provider B Service ${Date.now()}`,
      description: "Provider B exclusive service in Delhi 110001.",
      price: 650,
      categoryId: cat.id,
      inheritProviderPinCodes: false,
      servicePinCodes: ["110001"],
    }),
  });
  assert.equal(svcARes.status, 201);
  assert.equal(svcBRes.status, 201);
  const svcA = (await svcARes.json()).service;
  const svcB = (await svcBRes.json()).service;
  createdServiceIds.push(svcA.id, svcB.id);

  const staffA1Rec = await prisma.staffMember.findFirst({ where: { email: "qa-staff-a1@crescent.local" } });
  const staffA2Rec = await prisma.staffMember.findFirst({ where: { email: "qa-staff-a2@crescent.local" } });
  assert.ok(staffA1Rec && staffA2Rec);

  const slotA = await findCommonAvailableSlot(svcA.id, [staffA1Rec.id, staffA2Rec.id]);
  const slotB = await findCommonAvailableSlot(svcB.id, [staffB1Rec.id, staffB2Rec.id]);

  // Customers book both services
  const bookARes = await fetch(`${BASE}/api/bookings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: cust1.cookie },
    body: JSON.stringify({
      serviceId: svcA.id,
      startDate: slotA.date,
      timeSlot: slotA.timeSlot,
      serviceAddress: "Fort, Mumbai",
      servicePinCode: "400001",
    }),
  });
  const bookBRes = await fetch(`${BASE}/api/bookings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: cust2.cookie },
    body: JSON.stringify({
      serviceId: svcB.id,
      startDate: slotB.date,
      timeSlot: slotB.timeSlot,
      serviceAddress: "Connaught Place, Delhi",
      servicePinCode: "110001",
    }),
  });
  assert.equal(bookARes.status, 201);
  assert.equal(bookBRes.status, 201);
  const bookA = (await bookARes.json()).booking;
  const bookB = (await bookBRes.json()).booking;
  createdBookingIds.push(bookA.id, bookB.id);
  assert.equal(bookA.providerId, provA.json.user.id);
  assert.equal(bookB.providerId, provB.json.user.id);
  pass("Provider A and Provider B services booked with strict provider & PIN ownership");

  // Cross-provider isolation assertions
  const provAStaffList = await (await fetch(`${BASE}/api/staff`, { headers: { Cookie: provA.cookie } })).json();
  assert.ok(!provAStaffList.staff.some((s: { id: string }) => s.id === staffB1Rec.id), "Provider A must not see Provider B staff");

  const provABookings = await (await fetch(`${BASE}/api/bookings?scope=provider`, { headers: { Cookie: provA.cookie } })).json();
  assert.ok(!provABookings.bookings.some((b: { id: string }) => b.id === bookB.id), "Provider A must not see Provider B bookings");

  assert.equal(
    (await fetch(`${BASE}/api/staff`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: provA.cookie },
      body: JSON.stringify({ id: staffB1Rec.id, role: "Hijacked" }),
    })).status,
    403
  );
  assert.equal(
    (await fetch(`${BASE}/api/bookings/${bookA.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: provA.cookie },
      body: JSON.stringify({ staffId: staffB1Rec.id }),
    })).status,
    403
  );
  assert.equal(
    (await fetch(`${BASE}/api/services/${svcB.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: provA.cookie },
      body: JSON.stringify({ title: "Hijacked" }),
    })).status,
    403
  );
  assert.equal(
    (await fetch(`${BASE}/api/bookings/${bookB.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: provA.cookie },
      body: JSON.stringify({ status: "CANCELLED" }),
    })).status,
    403
  );
  assert.equal(
    (await fetch(`${BASE}/api/bookings/${bookB.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: cust1.cookie },
      body: JSON.stringify({ status: "CANCELLED" }),
    })).status,
    403
  );
  pass("All cross-provider & cross-customer IDOR attempts blocked with 403 Forbidden");

  // Workflow A: Provider A assigns Staff A1 -> A1 rejects -> Provider A reassigns Staff A2 -> A2 accepts

  const assignA1 = await fetch(`${BASE}/api/bookings/${bookA.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: provA.cookie },
    body: JSON.stringify({ staffId: staffA1Rec.id }),
  });
  assert.equal(assignA1.status, 200);
  assert.equal((await assignA1.json()).booking.staffAssignmentStatus, "PENDING");

  const rejectA1 = await fetch(`${BASE}/api/bookings/${bookA.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: staffA1.cookie },
    body: JSON.stringify({ staffAction: "REJECT", staffRejectionReason: "Busy on another site" }),
  });
  assert.equal(rejectA1.status, 200);
  assert.equal((await rejectA1.json()).booking.staffAssignmentStatus, "REJECTED");

  const assignA2 = await fetch(`${BASE}/api/bookings/${bookA.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: provA.cookie },
    body: JSON.stringify({ staffId: staffA2Rec.id }),
  });
  assert.equal(assignA2.status, 200);

  const acceptA2 = await fetch(`${BASE}/api/bookings/${bookA.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: staffA2.cookie },
    body: JSON.stringify({ staffAction: "ACCEPT" }),
  });
  assert.equal(acceptA2.status, 200);
  const finalBookA = (await acceptA2.json()).booking;
  assert.equal(finalBookA.staffId, staffA2Rec.id);
  assert.equal(finalBookA.staffAssignmentStatus, "ACCEPTED");
  assert.equal(finalBookA.paymentStatus, "UNPAID");
  pass("Workflow A (manual assign -> reject -> reassign -> accept) verified");

  // Workflow B: Provider B offers Book B to staff -> Staff A1 blocked (403) -> Staff B1 & B2 race concurrently -> 200 + 409
  const offerRes = await fetch(`${BASE}/api/bookings/${bookB.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: provB.cookie },
    body: JSON.stringify({ staffOfferAction: "OFFER" }),
  });
  assert.equal(offerRes.status, 200);
  assert.equal((await offerRes.json()).booking.staffAssignmentStatus, "OFFERED");

  // Staff A1 cannot see or accept Provider B's offer
  const staffABookings = await (await fetch(`${BASE}/api/bookings`, { headers: { Cookie: staffA1.cookie } })).json();
  assert.ok(!staffABookings.bookings.some((b: { id: string }) => b.id === bookB.id));
  assert.equal(
    (await fetch(`${BASE}/api/bookings/${bookB.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: staffA1.cookie },
      body: JSON.stringify({ staffAction: "ACCEPT" }),
    })).status,
    403
  );

  // Both Staff B1 & B2 see the offer and race simultaneously
  const sb1Jobs = await (await fetch(`${BASE}/api/bookings`, { headers: { Cookie: staffB1.cookie } })).json();
  assert.ok(sb1Jobs.bookings.some((b: { id: string }) => b.id === bookB.id), "Staff B1 must see open offer");

  const [raceB1, raceB2] = await Promise.all([
    fetch(`${BASE}/api/bookings/${bookB.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: staffB1.cookie },
      body: JSON.stringify({ staffAction: "ACCEPT" }),
    }),
    fetch(`${BASE}/api/bookings/${bookB.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: staffB2.cookie },
      body: JSON.stringify({ staffAction: "ACCEPT" }),
    }),
  ]);
  const raceStatuses = [raceB1.status, raceB2.status].sort((a, b) => a - b);
  assert.deepEqual(raceStatuses, [200, 409], `Concurrent offer accept must yield [200, 409], got ${raceStatuses}`);
  const winnerPayload = raceB1.status === 200 ? await raceB1.json() : await raceB2.json();
  assert.equal(winnerPayload.booking.staffAssignmentStatus, "ACCEPTED");
  assert.equal(winnerPayload.booking.paymentStatus, "UNPAID");
  pass("Workflow B (Offer to My Staff + atomic concurrent acceptance 200/409 + cross-staff 403) verified");

  // Admin Oversight of both providers
  for (const pid of [provA.json.user.id, provB.json.user.id]) {
    const ov = await fetch(`${BASE}/api/admin/providers/${pid}`, { headers: { Cookie: admin.cookie } });
    assert.equal(ov.status, 200);
    const json = await ov.json();
    assert.equal(json.provider.passwordHash, undefined);
  }
  pass("Admin oversight verified for both Provider A and Provider B");

  console.log(`\nALL MULTI-PROVIDER ISOLATION & STAFF WORKFLOW CHECKS PASSED (${passed}/${passed})`);
  } finally {
    if (createdBookingIds.length > 0) {
      await prisma.booking.deleteMany({ where: { id: { in: createdBookingIds } } });
    }
    if (createdServiceIds.length > 0) {
      await prisma.service.deleteMany({ where: { id: { in: createdServiceIds } } });
    }
    if (createdStaffIds.length > 0) {
      await prisma.staffMember.deleteMany({ where: { id: { in: createdStaffIds } } });
    }
    if (createdStaffUserIds.length > 0) {
      await prisma.notificationOutbox.deleteMany({ where: { recipientId: { in: createdStaffUserIds } } });
      await prisma.notification.deleteMany({ where: { userId: { in: createdStaffUserIds } } });
      await prisma.session.deleteMany({ where: { userId: { in: createdStaffUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdStaffUserIds } } });
    }
  }
}

main()
  .catch((err) => {
    console.error("QA multi-provider error:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
