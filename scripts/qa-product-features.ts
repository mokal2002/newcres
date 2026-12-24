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
  const pass = (m: string) => {
    passed += 1;
    console.log(`[PASS] ${m}`);
  };

  let cust = await login("qa-customer-3@crescent.local");
  const prov = await login("qa-provider-b@crescent.local");
  const admin = await login("qa-admin@crescent.local");

  // 1. Change Password
  const badPw = await fetch(`${BASE}/api/auth/change-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cust.cookie },
    body: JSON.stringify({ currentPassword: "WrongPassword", newPassword: "NewQaPass123!" }),
  });
  assert.equal(badPw.status, 400);
  const okPw = await fetch(`${BASE}/api/auth/change-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cust.cookie },
    body: JSON.stringify({ currentPassword: (process.env.QA_SEED_PASSWORD || (() => { const m = fs.existsSync(".env") ? fs.readFileSync(".env", "utf8").match(/^QA_SEED_PASSWORD="?([^"\r\n]+)"?/m) : null; return m ? m[1] : ""; })()), newPassword: "NewQaPass123!" }),
  });
  assert.equal(okPw.status, 200);
  // Password change revokes old session; re-login with new password to restore original password
  const custReauth = await login("qa-customer-3@crescent.local", "NewQaPass123!");
  assert.equal(custReauth.status, 200);
  const restorePw = await fetch(`${BASE}/api/auth/change-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: custReauth.cookie },
    body: JSON.stringify({ currentPassword: "NewQaPass123!", newPassword: (process.env.QA_SEED_PASSWORD || (() => { const m = fs.existsSync(".env") ? fs.readFileSync(".env", "utf8").match(/^QA_SEED_PASSWORD="?([^"\r\n]+)"?/m) : null; return m ? m[1] : ""; })()) }),
  });
  assert.equal(restorePw.status, 200);
  cust = await login("qa-customer-3@crescent.local");
  assert.equal(cust.status, 200);
  pass("Customer change-password rejects wrong password (400) and updates valid password (200)");

  // 2. Provider Verification Submission + RBAC
  const custVer = await fetch(`${BASE}/api/provider/verification`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cust.cookie },
    body: JSON.stringify({ documentType: "ID_CARD", documentUrl: "/uploads/id.pdf" }),
  });
  assert.equal(custVer.status, 403);
  const provVer = await fetch(`${BASE}/api/provider/verification`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: prov.cookie },
    body: JSON.stringify({ documentType: "BUSINESS_LICENSE", documentUrl: "https://example.com/lic.pdf", notes: "QA License" }),
  });
  assert.equal(provVer.status, 201);
  const dupVer = await fetch(`${BASE}/api/provider/verification`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: prov.cookie },
    body: JSON.stringify({ documentType: "ID_CARD", documentUrl: "https://example.com/id.pdf" }),
  });
  assert.equal(dupVer.status, 409);
  pass("Provider verification submission (201), duplicate guard (409), and customer RBAC block (403)");

  // 3. Account Deletion Request
  const delReq = await fetch(`${BASE}/api/account/deletion-request`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cust.cookie },
    body: JSON.stringify({ reason: "QA test account closure" }),
  });
  assert.equal(delReq.status, 201);
  const dupDel = await fetch(`${BASE}/api/account/deletion-request`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cust.cookie },
    body: JSON.stringify({ reason: "Duplicate request" }),
  });
  assert.equal(dupDel.status, 409);
  pass("Customer account deletion request (201) and duplicate pending guard (409)");

  // 4. Booking Reschedule + Refund Request
  const svc = await prisma.service.findUnique({ where: { slug: "qa-deep-clean-service" } });
  assert.ok(svc);
  const d1 = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  const d2 = new Date(Date.now() + 31 * 86_400_000).toISOString().slice(0, 10);
  const bRes = await fetch(`${BASE}/api/bookings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cust.cookie },
    body: JSON.stringify({ serviceId: svc.id, startDate: d1, timeSlot: "09:00 AM", servicePinCode: "400001" }),
  });
  assert.equal(bRes.status, 201);
  const bId = (await bRes.json()).booking.id;

  const resch = await fetch(`${BASE}/api/bookings/${bId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: cust.cookie },
    body: JSON.stringify({ startDate: d2, timeSlot: "02:00 PM" }),
  });
  assert.equal(resch.status, 200);
  assert.equal((await resch.json()).booking.timeSlot, "02:00 PM");
  pass("Customer booking reschedule updates startDate & timeSlot (200)");

  // Unpaid refund blocked -> 400
  const unpaidRef = await fetch(`${BASE}/api/refunds/request`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cust.cookie },
    body: JSON.stringify({ bookingId: bId, reason: "Testing unpaid refund guard" }),
  });
  assert.equal(unpaidRef.status, 400);

  // Pay -> Refund request -> Duplicate blocked
  await fetch(`${BASE}/api/payments/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cust.cookie },
    body: JSON.stringify({ bookingId: bId }),
  });
  const paidRef = await fetch(`${BASE}/api/refunds/request`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cust.cookie },
    body: JSON.stringify({ bookingId: bId, reason: "Need a refund for QA test" }),
  });
  assert.equal(paidRef.status, 201);
  pass("Customer refund request blocked on unpaid (400) and created on paid booking (201)");

  // 5. Public FAQ, Blog, and CMS page routes
  const faqPage = await fetch(`${BASE}/faq`);
  assert.equal(faqPage.status, 200);
  const blogPage = await fetch(`${BASE}/blog`);
  assert.equal(blogPage.status, 200);
  const cmsRes = await fetch(`${BASE}/api/admin/cms`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: admin.cookie },
    body: JSON.stringify({ kind: "page", title: "QA Public Page", slug: `qa-pub-${Date.now()}`, content: "<p>Hello Crescent</p>" }),
  });
  const cmsJson = await cmsRes.json();
  const pubPage = await fetch(`${BASE}/p/${cmsJson.page.slug}`);
  assert.equal(pubPage.status, 200);
  await fetch(`${BASE}/api/admin/cms?kind=page&id=${cmsJson.page.id}`, { method: "DELETE", headers: { Cookie: admin.cookie } });
  pass("Public /faq, /blog, and /p/[slug] CMS routes render HTTP 200");

  await prisma.refundRequest.deleteMany({ where: { bookingId: bId } });
  await prisma.payment.deleteMany({ where: { bookingId: bId } });
  await prisma.commission.deleteMany({ where: { bookingId: bId } });
  await prisma.booking.delete({ where: { id: bId } });
  console.log(`\nPRODUCT FEATURES SUMMARY: ${passed} passed, 0 failed.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
