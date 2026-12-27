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

async function findAvailableSlot(serviceId: string, staffId: string, startOffsetDays = 5, maxDays = 85) {
  for (let offset = startOffsetDays; offset < startOffsetDays + maxDays; offset++) {
    const date = new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    const res = await fetch(`${BASE}/api/services/${serviceId}/availability?date=${date}&staffId=${encodeURIComponent(staffId)}`);
    if (!res.ok) continue;
    const json = (await res.json()) as { slots?: { timeSlot?: string; available?: boolean }[] };
    const open = json.slots?.find((slot) => slot.available && slot.timeSlot);
    if (open?.timeSlot) return { date, timeSlot: open.timeSlot };
  }
  throw new Error(`No available slot found for service ${serviceId} and staff ${staffId} within ${maxDays} days.`);
}

async function main() {
  const createdServiceIds: string[] = [];
  const createdBookingIds: string[] = [];
  try {
  let passed = 0;
  const pass = (msg: string) => {
    passed += 1;
    console.log(`[PASS] ${msg}`);
  };

  const cust1 = await login("qa-customer-1@crescent.local");
  const prov1 = await login("qa-provider-a@crescent.local");
  const prov2 = await login("qa-provider-b@crescent.local");
  const staff1 = await login("qa-staff-a1@crescent.local");
  const admin = await login("qa-admin@crescent.local");
  assert.equal(cust1.status, 200);
  assert.equal(prov1.status, 200);
  assert.equal(prov2.status, 200);
  assert.equal(staff1.status, 200);
  assert.equal(admin.status, 200);

  const cat = await prisma.category.findFirst({ where: { isActive: true } });
  assert.ok(cat, "At least one active category must exist");

  // 1. Provider Service Area PIN Codes
  const badPinRes = await fetch(`${BASE}/api/auth/me`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov1.cookie },
    body: JSON.stringify({ servicePinCodes: ["012345"] }),
  });
  assert.equal(badPinRes.status, 400, "Invalid Indian PIN starting with 0 must be rejected");

  const goodPinRes = await fetch(`${BASE}/api/auth/me`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov1.cookie },
    body: JSON.stringify({ servicePinCodes: ["400001", "400002", "400001"] }),
  });
  assert.equal(goodPinRes.status, 200);
  assert.deepEqual((await goodPinRes.json()).user.servicePinCodes, ["400001", "400002"]);
  pass("Provider service area Indian PIN codes validated, deduplicated, and persisted");

  // 2. Provider-Owned Services + Spoof Resistance + Visibility
  const createSvcRes = await fetch(`${BASE}/api/services`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov1.cookie },
    body: JSON.stringify({
      title: `QA PIN Restricted Service ${Date.now()}`,
      description: "Comprehensive cleaning and sanitization strictly within Mumbai 400001.",
      price: 499,
      priceType: "FIXED",
      durationMinutes: 90,
      categoryId: cat.id,
      providerId: prov2.json.user.id, // spoof attempt must be ignored
      inheritProviderPinCodes: false,
      servicePinCodes: ["400001"],
    }),
  });
  assert.equal(createSvcRes.status, 201);
  const createdSvc = (await createSvcRes.json()).service;
  createdServiceIds.push(createdSvc.id);
  assert.equal(createdSvc.providerId, prov1.json.user.id, "Service must belong to authenticated provider");

  // Unpublish to DRAFT, verify owner sees it via scope=mine & public gets 404
  await fetch(`${BASE}/api/services/${createdSvc.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov1.cookie },
    body: JSON.stringify({ status: "DRAFT" }),
  });
  const mineRes = await fetch(`${BASE}/api/services?scope=mine&limit=50`, {
    headers: { Cookie: prov1.cookie },
  });
  assert.ok((await mineRes.json()).services.some((s: { id: string }) => s.id === createdSvc.id));

  const pubDraftRes = await fetch(`${BASE}/api/services/${createdSvc.id}`);
  assert.equal(pubDraftRes.status, 404, "Unpublished service must not be publicly accessible");

  // Cross-provider IDOR blocked
  const p2Edit = await fetch(`${BASE}/api/services/${createdSvc.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov2.cookie },
    body: JSON.stringify({ title: "Hijacked" }),
  });
  assert.equal(p2Edit.status, 403);
  const p2Del = await fetch(`${BASE}/api/services/${createdSvc.id}`, {
    method: "DELETE",
    headers: { Origin: ORIGIN, Cookie: prov2.cookie },
  });
  assert.equal(p2Del.status, 403);

  // Publish again
  await fetch(`${BASE}/api/services/${createdSvc.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov1.cookie },
    body: JSON.stringify({ status: "PUBLISHED" }),
  });
  pass("Provider service ownership, draft privacy, and cross-provider IDOR (403) verified");

  // 3. PIN Code Discovery & Booking Validation
  const discMatch = await fetch(`${BASE}/api/services?pinCode=400001&limit=50`);
  assert.equal(discMatch.status, 200);
  assert.ok((await discMatch.json()).services.some((s: { id: string }) => s.id === createdSvc.id));

  const discMiss = await fetch(`${BASE}/api/services?pinCode=110001&limit=50`);
  assert.equal(discMiss.status, 200);
  assert.ok(!(await discMiss.json()).services.some((s: { id: string }) => s.id === createdSvc.id));

  const staffMember = await prisma.staffMember.findFirst({
    where: { email: "qa-staff-a1@crescent.local", providerId: prov1.json.user.id },
  });
  assert.ok(staffMember);

  const { date: slotDate, timeSlot: chosenSlot } = await findAvailableSlot(createdSvc.id, staffMember.id);
  const outOfAreaBook = await fetch(`${BASE}/api/bookings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: cust1.cookie },
    body: JSON.stringify({
      serviceId: createdSvc.id,
      startDate: slotDate,
      timeSlot: chosenSlot,
      serviceAddress: "Marine Lines",
      servicePinCode: "400002", // inherited provider PIN, but service restricted to 400001
    }),
  });
  assert.equal(outOfAreaBook.status, 400, "Booking outside service-restricted PIN must fail (400)");

  const validBookRes = await fetch(`${BASE}/api/bookings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: cust1.cookie },
    body: JSON.stringify({
      serviceId: createdSvc.id,
      startDate: slotDate,
      timeSlot: chosenSlot,
      serviceAddress: "Fort, Mumbai",
      servicePinCode: "400001",
      notes: "Call on arrival",
    }),
  });
  assert.equal(validBookRes.status, 201);
  const booking = (await validBookRes.json()).booking;
  createdBookingIds.push(booking.id);
  assert.equal(booking.providerId, prov1.json.user.id);
  assert.equal(booking.servicePinCode, "400001");
  pass("PIN code discovery filtering and booking area enforcement verified");

  // 4. Staff CRUD, Deactivation Guard, Cross-Provider Isolation & Job Acceptance

  // Provider 2 cannot edit Provider 1's staff
  const p2StaffPatch = await fetch(`${BASE}/api/staff`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov2.cookie },
    body: JSON.stringify({ id: staffMember.id, role: "Hijacked" }),
  });
  assert.equal(p2StaffPatch.status, 403);

  // Deactivate staff -> cannot assign -> reactivate
  const deactRes = await fetch(`${BASE}/api/staff`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov1.cookie },
    body: JSON.stringify({ id: staffMember.id, isActive: false, confirmConflicts: true }),
  });
  assert.equal(deactRes.status, 200);

  const assignInactive = await fetch(`${BASE}/api/bookings/${booking.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov1.cookie },
    body: JSON.stringify({ staffId: staffMember.id }),
  });
  assert.equal(assignInactive.status, 400, "Inactive staff cannot be assigned");

  await fetch(`${BASE}/api/staff`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov1.cookie },
    body: JSON.stringify({ id: staffMember.id, isActive: true }),
  });

  // Deactivating staff revoked their prior session; re-authenticate after reactivation
  const staleStaffCheck = await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: staff1.cookie } });
  assert.equal(staleStaffCheck.status, 401, "Prior staff session must be revoked on deactivation");
  const staff1Active = await login("qa-staff-a1@crescent.local");

  // Assign active staff -> PENDING -> Staff rejects -> unassigned -> reassign -> Staff accepts
  const assignOk = await fetch(`${BASE}/api/bookings/${booking.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov1.cookie },
    body: JSON.stringify({ staffId: staffMember.id }),
  });
  assert.equal(assignOk.status, 200);
  assert.equal((await assignOk.json()).booking.staffAssignmentStatus, "PENDING");

  const rejectRes = await fetch(`${BASE}/api/bookings/${booking.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: staff1Active.cookie },
    body: JSON.stringify({ staffAction: "REJECT", staffRejectionReason: "Conflict on route" }),
  });
  assert.equal(rejectRes.status, 200);
  const rejectedBooking = (await rejectRes.json()).booking;
  assert.equal(rejectedBooking.staffId, null);
  assert.equal(rejectedBooking.staffAssignmentStatus, "REJECTED");

  // Reassign & accept
  await fetch(`${BASE}/api/bookings/${booking.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov1.cookie },
    body: JSON.stringify({ staffId: staffMember.id }),
  });
  const acceptRes = await fetch(`${BASE}/api/bookings/${booking.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: staff1Active.cookie },
    body: JSON.stringify({ staffAction: "ACCEPT" }),
  });
  assert.equal(acceptRes.status, 200);
  const acceptedBooking = (await acceptRes.json()).booking;
  assert.equal(acceptedBooking.staffAssignmentStatus, "ACCEPTED");
  assert.equal(acceptedBooking.paymentStatus, "UNPAID", "Staff acceptance must not alter paymentStatus");
  assert.ok(Array.isArray(acceptedBooking.statusHistory) && acceptedBooking.statusHistory.length >= 4);

  // Verify existing booking persists even if provider changes PIN codes later
  await fetch(`${BASE}/api/auth/me`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov1.cookie },
    body: JSON.stringify({ servicePinCodes: ["560001"] }),
  });
  const custBookingsRes = await fetch(`${BASE}/api/bookings`, { headers: { Cookie: cust1.cookie } });
  assert.ok((await custBookingsRes.json()).bookings.some((b: { id: string }) => b.id === booking.id));
  pass("Staff CRUD, inactive guard, reject/reassign/accept lifecycle, and booking history verified");

  // 5. Admin Provider Oversight Endpoint + UI
  const custOv = await fetch(`${BASE}/api/admin/providers/${prov1.json.user.id}`, {
    headers: { Cookie: cust1.cookie },
  });
  assert.equal(custOv.status, 403);

  const adminOv = await fetch(`${BASE}/api/admin/providers/${prov1.json.user.id}`, {
    headers: { Cookie: admin.cookie },
  });
  assert.equal(adminOv.status, 200);
  const adminOvJson = await adminOv.json();
  assert.equal(adminOvJson.provider.passwordHash, undefined, "Sensitive credentials must never be exposed");
  assert.ok(adminOvJson.provider.services.length > 0);
  assert.ok(adminOvJson.provider.staffMembers.length > 0);

  const adminUiRes = await fetch(`${BASE}/admin/providers/${prov1.json.user.id}`, {
    headers: { Cookie: admin.cookie },
  });
  assert.equal(adminUiRes.status, 200);
  pass("Admin provider oversight API & UI verified with zero credential exposure");

  // Restore prov1 servicePinCodes to ["400001", "400002"]
  await fetch(`${BASE}/api/auth/me`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov1.cookie },
    body: JSON.stringify({ servicePinCodes: ["400001", "400002"] }),
  });

  console.log(`\nALL PROVIDER OPERATIONS CHECKS PASSED (${passed}/${passed})`);
  } finally {
    if (createdBookingIds.length > 0) {
      await prisma.booking.deleteMany({ where: { id: { in: createdBookingIds } } });
    }
    if (createdServiceIds.length > 0) {
      await prisma.service.deleteMany({ where: { id: { in: createdServiceIds } } });
    }
  }
}

main()
  .catch((err) => {
    console.error("QA provider operations error:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
