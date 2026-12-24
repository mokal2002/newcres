import fs from "node:fs";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const BASE = "http://localhost:3000";

async function login(email: string, password = (process.env.QA_SEED_PASSWORD || (() => { const m = fs.existsSync(".env") ? fs.readFileSync(".env", "utf8").match(/^QA_SEED_PASSWORD="?([^"\r\n]+)"?/m) : null; return m ? m[1] : ""; })())) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const sc = res.headers.get("set-cookie") || "";
  const m = sc.match(/truelysell_session=[^;]+/);
  return { status: res.status, cookie: m ? m[0] : "", json: await res.json() };
}

async function main() {
  let passed = 0;
  const pass = (msg: string) => {
    passed += 1;
    console.log(`[PASS] ${msg}`);
  };

  // Seeded QA accounts
  const cust1 = await login("qa-customer-1@crescent.local");
  const cust2 = await login("qa-customer-2@crescent.local");
  const prov1 = await login("qa-provider-a@crescent.local");
  const prov2 = await login("qa-provider-b@crescent.local");
  const staff1 = await login("qa-staff-a1@crescent.local");
  assert.equal(cust1.status, 200);
  assert.equal(cust2.status, 200);
  assert.equal(prov1.status, 200);
  assert.equal(prov2.status, 200);
  assert.equal(staff1.status, 200);

  const svc = await prisma.service.findUnique({
    where: { slug: "qa-deep-clean-service" },
    include: { category: true },
  });
  assert.ok(svc, "qa-deep-clean-service must exist via qa-seed.mjs");

  const staffMember = await prisma.staffMember.findFirst({
    where: { email: "qa-staff-a1@crescent.local", providerId: prov1.json.user.id },
  });
  assert.ok(staffMember, "qa-staff-1 must exist under qa-provider-1");

  // 1. Discovery filters & pagination
  const discPages = [
    "/services?q=Clean",
    `/services?category=${encodeURIComponent(svc.category.slug)}&minPrice=10&maxPrice=500&sort=price_asc&page=1`,
    "/services?location=London&sort=rating",
  ];
  for (const url of discPages) {
    const r = await fetch(`${BASE}${url}`);
    assert.equal(r.status, 200, `Expected 200 for ${url}`);
  }
  const apiSvcRes = await fetch(`${BASE}/api/services?q=QA`);
  assert.equal(apiSvcRes.status, 200);
  const apiSvcJson = await apiSvcRes.json();
  assert.ok(Array.isArray(apiSvcJson.services) && apiSvcJson.services.length > 0);
  pass("Marketplace discovery filters (/services + /api/services) return 200 with matching results");

  // 2. Concurrent slot collision test
  const pickWeekday = (minDays: number, span: number) => {
    let d = new Date(Date.now() + (minDays + Math.floor(Math.random() * span)) * 86_400_000);
    while (d.getUTCDay() === 0 || d.getUTCDay() === 6) {
      d = new Date(d.getTime() + 86_400_000);
    }
    return d.toISOString().slice(0, 10);
  };
  const slotDate = pickWeekday(35, 15);
  const slotTime = "10:00 AM";
  const [bA, bB] = await Promise.all([
    fetch(`${BASE}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust1.cookie },
      body: JSON.stringify({ serviceId: svc.id, startDate: slotDate, timeSlot: slotTime, servicePinCode: "400001" }),
    }),
    fetch(`${BASE}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust2.cookie },
      body: JSON.stringify({ serviceId: svc.id, startDate: slotDate, timeSlot: slotTime, servicePinCode: "400001" }),
    }),
  ]);
  const statuses = [bA.status, bB.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [201, 409], "Concurrent same-slot booking must yield 201 and 409");
  const winnerPayload = bA.status === 201 ? await bA.json() : await bB.json();
  const winnerCookie = bA.status === 201 ? cust1.cookie : cust2.cookie;
  const winnerUser = bA.status === 201 ? cust1.json.user : cust2.json.user;
  const loserCookie = bA.status === 201 ? cust2.cookie : cust1.cookie;
  const bookingId = winnerPayload.booking.id;
  pass("Concurrent same-slot booking collision prevented cleanly (201 + 409)");

  // 3. Unauthorized transition & unpaid-booking guard
  const unpaidComplete = await fetch(`${BASE}/api/bookings/${bookingId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: prov1.cookie },
    body: JSON.stringify({ status: "COMPLETED" }),
  });
  assert.equal(unpaidComplete.status, 409, "Unpaid booking cannot jump to COMPLETED");

  const unpaidInProg = await fetch(`${BASE}/api/bookings/${bookingId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: prov1.cookie },
    body: JSON.stringify({ status: "IN_PROGRESS" }),
  });
  assert.equal(unpaidInProg.status, 409, "Unpaid booking cannot jump to IN_PROGRESS");

  const unpaidPaid = await fetch(`${BASE}/api/bookings/${bookingId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: prov1.cookie },
    body: JSON.stringify({ status: "PAID" }),
  });
  assert.equal(unpaidPaid.status, 409, "Unpaid booking cannot be marked PAID via PATCH");

  // RBAC: Customer cannot accept booking or assign staff
  const custAccept = await fetch(`${BASE}/api/bookings/${bookingId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: winnerCookie },
    body: JSON.stringify({ status: "PAY_TO_CONFIRM" }),
  });
  assert.equal(custAccept.status, 403);

  // RBAC: Unrelated provider cannot modify booking
  const otherProvPatch = await fetch(`${BASE}/api/bookings/${bookingId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: prov2.cookie },
    body: JSON.stringify({ status: "PAY_TO_CONFIRM" }),
  });
  assert.equal(otherProvPatch.status, 403);

  // RBAC: Staff cannot access unassigned booking
  const unassignedStaffPatch = await fetch(`${BASE}/api/bookings/${bookingId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: staff1.cookie },
    body: JSON.stringify({ status: "IN_PROGRESS" }),
  });
  assert.equal(unassignedStaffPatch.status, 403);
  pass("Booking transition guards (409 on unpaid PAID/IN_PROGRESS/COMPLETED) and RBAC (403) enforced");

  // 4. Reschedule booking
  const newDate = pickWeekday(55, 20);
  const reschedRes = await fetch(`${BASE}/api/bookings/${bookingId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: winnerCookie },
    body: JSON.stringify({ startDate: newDate, timeSlot: "02:00 PM" }),
  });
  assert.equal(reschedRes.status, 200);
  const reschedJson = await reschedRes.json();
  assert.equal(reschedJson.booking.timeSlot, "02:00 PM");
  pass("Customer reschedules booking to new date/slot (200)");

  // 5. Provider accepts -> Sandbox checkout -> Staff assignment -> Staff IN_PROGRESS -> Provider COMPLETED
  const acceptRes = await fetch(`${BASE}/api/bookings/${bookingId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: prov1.cookie },
    body: JSON.stringify({ status: "PAY_TO_CONFIRM" }),
  });
  assert.equal(acceptRes.status, 200);

  const checkoutRes = await fetch(`${BASE}/api/payments/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: winnerCookie },
    body: JSON.stringify({ bookingId }),
  });
  assert.equal(checkoutRes.status, 200, "Sandbox checkout should pay booking");

  const assignRes = await fetch(`${BASE}/api/bookings/${bookingId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: prov1.cookie },
    body: JSON.stringify({ staffId: staffMember.id }),
  });
  assert.equal(assignRes.status, 200);
  assert.equal((await assignRes.json()).booking.staffId, staffMember.id);

  const staffProgRes = await fetch(`${BASE}/api/bookings/${bookingId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: staff1.cookie },
    body: JSON.stringify({ status: "IN_PROGRESS" }),
  });
  assert.equal(staffProgRes.status, 200);

  const completeRes = await fetch(`${BASE}/api/bookings/${bookingId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: prov1.cookie },
    body: JSON.stringify({ status: "COMPLETED" }),
  });
  assert.equal(completeRes.status, 200);
  assert.equal((await completeRes.json()).booking.status, "COMPLETED");

  // Terminal guard: COMPLETED booking cannot be reopened or cancelled
  const reopenCompleted = await fetch(`${BASE}/api/bookings/${bookingId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: prov1.cookie },
    body: JSON.stringify({ status: "IN_PROGRESS" }),
  });
  assert.equal(reopenCompleted.status, 409);
  pass("Full booking lifecycle (PAY_TO_CONFIRM -> Sandbox PAID -> Staff assigned -> IN_PROGRESS -> COMPLETED + terminal 409 guard)");

  // 6. Customer 5-star review + Provider reply
  const revRes = await fetch(`${BASE}/api/reviews`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: winnerCookie },
    body: JSON.stringify({
      serviceId: svc.id,
      bookingId,
      rating: 5,
      comment: "QA end-to-end spotless work!",
    }),
  });
  assert.equal(revRes.status, 201);
  const reviewId = (await revRes.json()).review.id;

  const replyRes = await fetch(`${BASE}/api/reviews/${reviewId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: prov1.cookie },
    body: JSON.stringify({ reply: "Thank you for choosing QA Pro Studio 1!" }),
  });
  assert.equal(replyRes.status, 200);
  assert.equal((await replyRes.json()).review.reply, "Thank you for choosing QA Pro Studio 1!");
  pass("Customer submits review (201) and Provider replies (200)");

  // 7. Customer-Provider Messaging + Notifications + Mark Read
  const msgRes = await fetch(`${BASE}/api/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: winnerCookie },
    body: JSON.stringify({
      recipientId: prov1.json.user.id,
      serviceId: svc.id,
      content: "Hello provider, confirming access code for QA test.",
    }),
  });
  assert.equal(msgRes.status, 201);

  const provMsgs = await fetch(`${BASE}/api/messages`, {
    headers: { Cookie: prov1.cookie },
  });
  assert.equal(provMsgs.status, 200);
  const provMsgsJson = await provMsgs.json();
  assert.ok(Array.isArray(provMsgsJson.conversations) && provMsgsJson.conversations.length > 0);

  const notifRes = await fetch(`${BASE}/api/notifications`, {
    headers: { Cookie: prov1.cookie },
  });
  assert.equal(notifRes.status, 200);
  const notifJson = await notifRes.json();
  assert.ok(Array.isArray(notifJson.notifications) && notifJson.notifications.length > 0);

  const markReadRes = await fetch(`${BASE}/api/notifications`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: prov1.cookie },
    body: JSON.stringify({ markAll: true }),
  });
  assert.equal(markReadRes.status, 200);
  pass("Customer-provider messaging, unread notifications, and mark-all-read verified");

  // 8. Second booking cancellation + terminal guard
  const cancelDate = new Date(Date.now() + 47 * 86_400_000).toISOString().slice(0, 10);
  const b2Res = await fetch(`${BASE}/api/bookings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: loserCookie },
    body: JSON.stringify({ serviceId: svc.id, startDate: cancelDate, timeSlot: "04:00 PM", servicePinCode: "400001" }),
  });
  assert.equal(b2Res.status, 201);
  const b2Id = (await b2Res.json()).booking.id;

  const cancelRes = await fetch(`${BASE}/api/bookings/${b2Id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: loserCookie },
    body: JSON.stringify({ status: "CANCELLED", cancellationReason: "QA schedule conflict" }),
  });
  assert.equal(cancelRes.status, 200);
  assert.equal((await cancelRes.json()).booking.status, "CANCELLED");

  const reopenCancelled = await fetch(`${BASE}/api/bookings/${b2Id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: prov1.cookie },
    body: JSON.stringify({ status: "PAY_TO_CONFIRM" }),
  });
  assert.equal(reopenCancelled.status, 409, "Cancelled booking cannot be reopened");
  pass(`Customer cancellation + terminal guard verified (winner: ${winnerUser.email})`);

  console.log(`\nALL MARKETPLACE WORKFLOW CHECKS PASSED (${passed}/${passed})`);
}

main()
  .catch((err) => {
    console.error("QA marketplace workflow error:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
