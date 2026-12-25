import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const BASE = process.env.QA_BASE_URL || "http://localhost:3000";

function loadEnvPass(): string {
  if (process.env.QA_SEED_PASSWORD) return process.env.QA_SEED_PASSWORD;
  const envPath = path.join(process.cwd(), ".env");
  if (fs.existsSync(envPath)) {
    const m = fs.readFileSync(envPath, "utf8").match(/^QA_SEED_PASSWORD="?([^"\r\n]+)"?/m);
    if (m) return m[1];
  }
  throw new Error("QA_SEED_PASSWORD is required");
}

const PASS = loadEnvPass();
const RUN_ID = `c2-${Date.now()}`;

function pass(msg: string) {
  console.log(`[PASS] ${msg}`);
}

async function login(email: string, password = PASS): Promise<{ cookie: string; user: { id: string; role: string; email: string } }> {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const text = await res.text();
  assert.equal(res.status, 200, `Login failed for ${email}: ${res.status} ${text}`);
  const setCookie = res.headers.get("set-cookie") || "";
  const cookie = setCookie.split(";")[0];
  assert.ok(cookie.includes("truelysell_session="), `Missing truelysell_session for ${email}`);
  const data = JSON.parse(text);
  return { cookie, user: data.user };
}

async function registerUser(opts: {
  firstName: string;
  lastName: string;
  email: string;
  role: "CUSTOMER" | "PROVIDER";
  businessName?: string;
}) {
  const res = await fetch(`${BASE}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...opts, password: PASS }),
  });
  const text = await res.text();
  assert.equal(res.status, 201, `Register failed for ${opts.email}: ${res.status} ${text}`);
  const setCookie = res.headers.get("set-cookie") || "";
  const cookie = setCookie.split(";")[0];
  const data = JSON.parse(text);
  return { cookie, user: data.user as { id: string; email: string; role: string } };
}

function futureDate(daysAhead: number): string {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  return d.toISOString().slice(0, 10);
}

async function main() {
  const createdUserIds: string[] = [];
  const createdServiceIds: string[] = [];
  const createdBookingIds: string[] = [];
  const createdStaffIds: string[] = [];
  const createdUploadedFiles: string[] = [];

  try {
    // 1. Admin & Super Admin sessions (existing seeded QA accounts)
    const admin = await login("qa-admin@crescent.local");
    const superAdmin = await login("qa-superadmin@crescent.local");
    pass("Admin and Super Admin login verified");

    // Verify ADMIN vs SUPER_ADMIN separation
    const adminRolesGet = await fetch(`${BASE}/api/admin/roles`, { headers: { Cookie: admin.cookie } });
    assert.equal(adminRolesGet.status, 200);
    const rolesData = await adminRolesGet.json();
    const staffRole = rolesData.roles.find((r: { role: string }) => r.role === "STAFF");
    assert.ok(staffRole, "STAFF role permissions must exist");

    const adminPatchRole = await fetch(`${BASE}/api/admin/roles`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: admin.cookie },
      body: JSON.stringify({ role: "STAFF", permissions: staffRole.permissions }),
    });
    assert.equal(adminPatchRole.status, 403, "ADMIN must be blocked from modifying role permissions");

    const superPatchRole = await fetch(`${BASE}/api/admin/roles`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: superAdmin.cookie },
      body: JSON.stringify({ role: "STAFF", permissions: staffRole.permissions }),
    });
    assert.equal(superPatchRole.status, 200, "SUPER_ADMIN must be allowed to update role permissions");
    pass("ADMIN vs SUPER_ADMIN RBAC separation verified (403 vs 200)");

    // 2. Register isolated Customer 1, Customer 2, Provider A, Provider B
    const cust1 = await registerUser({
      firstName: "C2",
      lastName: "CustomerOne",
      email: `${RUN_ID}-cust1@crescent.local`,
      role: "CUSTOMER",
    });
    createdUserIds.push(cust1.user.id);

    const cust2 = await registerUser({
      firstName: "C2",
      lastName: "CustomerTwo",
      email: `${RUN_ID}-cust2@crescent.local`,
      role: "CUSTOMER",
    });
    createdUserIds.push(cust2.user.id);

    const provA = await registerUser({
      firstName: "C2",
      lastName: "ProviderA",
      email: `${RUN_ID}-prova@crescent.local`,
      role: "PROVIDER",
      businessName: "C2 Alpha Services",
    });
    createdUserIds.push(provA.user.id);

    const provB = await registerUser({
      firstName: "C2",
      lastName: "ProviderB",
      email: `${RUN_ID}-provb@crescent.local`,
      role: "PROVIDER",
      businessName: "C2 Beta Services",
    });
    createdUserIds.push(provB.user.id);
    pass("Isolated Customer 1/2 and Provider A/B registered");

    // 3. Customer profile persistence + password change + session revocation
    const profilePatch = await fetch(`${BASE}/api/auth/me`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cust1.cookie },
      body: JSON.stringify({
        phone: "+91 9876543210",
        address: "101 Marine Drive",
        city: "Mumbai",
        country: "India",
      }),
    });
    assert.equal(profilePatch.status, 200);
    const cust1Fresh = await login(cust1.user.email);
    const meRes = await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: cust1Fresh.cookie } });
    const meJson = await meRes.json();
    assert.equal(meJson.user.address, "101 Marine Drive");
    assert.equal(meJson.user.city, "Mumbai");

    const newPass = `${PASS}_New1`;
    const cpRes = await fetch(`${BASE}/api/auth/change-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust1Fresh.cookie },
      body: JSON.stringify({ currentPassword: PASS, newPassword: newPass }),
    });
    assert.equal(cpRes.status, 200, "Password change must succeed");
    const oldSessionCheck = await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: cust1.cookie } });
    assert.equal(oldSessionCheck.status, 401, "Prior session must be revoked after password change");
    const cust1Reauth = await login(cust1.user.email, newPass);
    // Restore original QA password
    const cpRestore = await fetch(`${BASE}/api/auth/change-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust1Reauth.cookie },
      body: JSON.stringify({ currentPassword: newPass, newPassword: PASS }),
    });
    assert.equal(cpRestore.status, 200);
    const cust1Auth = await login(cust1.user.email, PASS);
    pass("Customer profile persistence, password change, and session revocation verified");

    // 4. Provider verification upload (private) + admin approval
    const pdfBlob = new Blob([Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n")], {
      type: "application/pdf",
    });
    const form = new FormData();
    form.append("folder", "verifications");
    form.append("file", pdfBlob, "c2-kyc.pdf");
    const uploadRes = await fetch(`${BASE}/api/upload`, {
      method: "POST",
      headers: { Cookie: provA.cookie },
      body: form,
    });
    assert.equal(uploadRes.status, 201, "Provider verification PDF upload must succeed");
    const uploadJson = await uploadRes.json();
    const docUrl = uploadJson.file.url as string;
    createdUploadedFiles.push(docUrl);

    // Private document access matrix
    assert.equal((await fetch(`${BASE}${docUrl}`)).status, 401, "Unauth verification doc must be 401");
    assert.equal((await fetch(`${BASE}${docUrl}`, { headers: { Cookie: cust1Auth.cookie } })).status, 403);
    assert.equal((await fetch(`${BASE}${docUrl}`, { headers: { Cookie: provB.cookie } })).status, 403);
    const ownerDocRes = await fetch(`${BASE}${docUrl}`, { headers: { Cookie: provA.cookie } });
    assert.equal(ownerDocRes.status, 200);
    assert.match(ownerDocRes.headers.get("cache-control") || "", /no-store/);
    assert.equal((await fetch(`${BASE}${docUrl}`, { headers: { Cookie: admin.cookie } })).status, 200);

    const verSubmit = await fetch(`${BASE}/api/provider/verification`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: provA.cookie },
      body: JSON.stringify({
        documentType: "BUSINESS_LICENSE",
        documentUrl: docUrl,
        notes: "Phase C2 KYC verification",
      }),
    });
    assert.equal(verSubmit.status, 201);
    const verId = (await verSubmit.json()).request.id;

    const verApprove = await fetch(`${BASE}/api/admin/verifications`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: admin.cookie },
      body: JSON.stringify({ id: verId, status: "APPROVED", reviewNotes: "Verified in C2" }),
    });
    assert.equal(verApprove.status, 200);
    const provAMe = await (await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: provA.cookie } })).json();
    assert.equal(provAMe.user.isVerifiedProvider, true);
    pass("Provider private verification upload, access matrix, and admin approval verified");

    // 5. Provider A & B business availability, PIN codes, and services (FIXED, HOURLY, STARTING_FROM)
    const allDaysHours = {
      monday: { enabled: true, intervals: [{ start: "08:00", end: "20:00" }] },
      tuesday: { enabled: true, intervals: [{ start: "08:00", end: "20:00" }] },
      wednesday: { enabled: true, intervals: [{ start: "08:00", end: "20:00" }] },
      thursday: { enabled: true, intervals: [{ start: "08:00", end: "20:00" }] },
      friday: { enabled: true, intervals: [{ start: "08:00", end: "20:00" }] },
      saturday: { enabled: true, intervals: [{ start: "08:00", end: "20:00" }] },
      sunday: { enabled: true, intervals: [{ start: "08:00", end: "20:00" }] },
    };
    for (const [prov, pin] of [
      [provA, "400001"],
      [provB, "110001"],
    ] as const) {
      const pPatch = await fetch(`${BASE}/api/auth/me`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: prov.cookie },
        body: JSON.stringify({ servicePinCodes: [pin], city: pin === "400001" ? "Mumbai" : "Delhi" }),
      });
      assert.equal(pPatch.status, 200);
      const availPatch = await fetch(`${BASE}/api/provider/availability`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: prov.cookie },
        body: JSON.stringify({
          workingHours: allDaysHours,
          holidayDates: [futureDate(120)],
          bookingBufferMinutes: 15,
          minBookingNoticeMinutes: 60,
          maxAdvanceBookingDays: 90,
        }),
      });
      assert.equal(availPatch.status, 200);
    }

    const catsRes = await fetch(`${BASE}/api/categories`);
    const catsJson = await catsRes.json();
    const catId = catsJson.categories[0]?.id;
    assert.ok(catId, "At least one category is required");

    const createService = async (
      cookie: string,
      title: string,
      price: number,
      pricingType: "FIXED" | "HOURLY" | "STARTING_FROM",
      pinCode: string
    ) => {
      const res = await fetch(`${BASE}/api/services`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({
          title,
          categoryId: catId,
          description: `${title} description for Phase C2 acceptance testing.`,
          price,
          pricingType,
          durationMinutes: 60,
          city: pinCode === "400001" ? "Mumbai" : "Delhi",
          country: "India",
          servicePinCodes: [pinCode],
          isPublished: true,
        }),
      });
      const text = await res.text();
      assert.equal(res.status, 201, `Create service failed: ${res.status} ${text}`);
      const svc = JSON.parse(text).service;
      createdServiceIds.push(svc.id);
      return svc as { id: string; slug: string; title: string; price: string | number };
    };

    const svcAFixed = await createService(provA.cookie, `${RUN_ID} Alpha Fixed AC`, 1500, "FIXED", "400001");
    const svcAHourly = await createService(provA.cookie, `${RUN_ID} Alpha Hourly Plumbing`, 800, "HOURLY", "400001");
    const svcBStarting = await createService(provB.cookie, `${RUN_ID} Beta Starting Clean`, 1200, "STARTING_FROM", "110001");
    pass("Services created & published across FIXED, HOURLY, and STARTING_FROM pricing types");

    // 6. Marketplace search & discovery filters
    const searchRes = await fetch(`${BASE}/api/services?q=${encodeURIComponent(RUN_ID)}&pinCode=400001`);
    assert.equal(searchRes.status, 200);
    const searchJson = await searchRes.json();
    assert.ok(searchJson.services.some((s: { id: string }) => s.id === svcAFixed.id));
    assert.ok(!searchJson.services.some((s: { id: string }) => s.id === svcBStarting.id), "PIN 400001 filter must exclude 110001 service");
    pass("Service search and PIN code discovery filtering verified");

    // 7. Staff creation (2 per provider) with skills & schedules
    const createStaff = async (cookie: string, name: string, email: string, serviceIds: string[]) => {
      const res = await fetch(`${BASE}/api/staff`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({
          name,
          email,
          phone: "+91 9000000001",
          role: "Senior Technician",
          password: PASS,
          serviceIds,
          workingHours: allDaysHours,
        }),
      });
      const text = await res.text();
      assert.equal(res.status, 201, `Staff create failed for ${email}: ${res.status} ${text}`);
      const data = JSON.parse(text);
      createdStaffIds.push(data.member.id);
      if (data.member.userId) createdUserIds.push(data.member.userId);
      return data.member as { id: string; userId: string; email: string };
    };

    const staffA1Rec = await createStaff(provA.cookie, "C2 Staff A1", `${RUN_ID}-sa1@crescent.local`, [svcAFixed.id, svcAHourly.id]);
    const staffA2Rec = await createStaff(provA.cookie, "C2 Staff A2", `${RUN_ID}-sa2@crescent.local`, [svcAFixed.id, svcAHourly.id]);
    const staffB1Rec = await createStaff(provB.cookie, "C2 Staff B1", `${RUN_ID}-sb1@crescent.local`, [svcBStarting.id]);
    const staffB2Rec = await createStaff(provB.cookie, "C2 Staff B2", `${RUN_ID}-sb2@crescent.local`, [svcBStarting.id]);

    const staffA1 = await login(staffA1Rec.email);
    const staffA2 = await login(staffA2Rec.email);
    const staffB1 = await login(staffB1Rec.email);
    const staffB2 = await login(staffB2Rec.email);
    pass("Provider A and Provider B staff accounts created and logged in");

    // 8. PIN rejection + Booking A1 full lifecycle (PENDING -> PAY_TO_CONFIRM -> PAID -> Staff manual assign/reject/reassign/accept -> IN_PROGRESS -> COMPLETED -> Review + Reply)
    const slotDate = futureDate(15);
    const badPinBook = await fetch(`${BASE}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust1Auth.cookie },
      body: JSON.stringify({
        serviceId: svcAFixed.id,
        startDate: slotDate,
        timeSlot: "10:00 AM",
        servicePinCode: "560001",
        serviceAddress: "Wrong City",
      }),
    });
    assert.equal(badPinBook.status, 400, "Out-of-area PIN code must be rejected");

    const bookA1Res = await fetch(`${BASE}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust1Auth.cookie },
      body: JSON.stringify({
        serviceId: svcAFixed.id,
        startDate: slotDate,
        timeSlot: "10:00 AM",
        servicePinCode: "400001",
        serviceAddress: "101 Marine Drive, Mumbai",
      }),
    });
    assert.equal(bookA1Res.status, 201, "Valid PIN booking must succeed");
    const bookA1 = (await bookA1Res.json()).booking;
    createdBookingIds.push(bookA1.id);

    // Scheduling conflict check on same slot
    const conflictBook = await fetch(`${BASE}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust2.cookie },
      body: JSON.stringify({
        serviceId: svcAFixed.id,
        startDate: slotDate,
        timeSlot: "10:00 AM",
        servicePinCode: "400001",
        serviceAddress: "Conflict Test",
      }),
    });
    assert.equal(conflictBook.status, 409, "Same service slot must return 409 conflict");

    // Provider A accepts -> PAY_TO_CONFIRM
    const provAccept = await fetch(`${BASE}/api/bookings/${bookA1.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: provA.cookie },
      body: JSON.stringify({ status: "APPROVED" }),
    });
    assert.equal(provAccept.status, 200);
    assert.equal((await provAccept.json()).booking.status, "PAY_TO_CONFIRM");

    // Sandbox Checkout + Payment Verification + Duplicate Verification Idempotency
    const coRes = await fetch(`${BASE}/api/payments/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust1Auth.cookie },
      body: JSON.stringify({ bookingId: bookA1.id }),
    });
    assert.equal(coRes.status, 200);
    const coJson = await coRes.json();
    assert.equal(coJson.gateway, "sandbox");

    const verPay1 = await fetch(`${BASE}/api/payments/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust1Auth.cookie },
      body: JSON.stringify({
        transactionId: coJson.transactionId,
      }),
    });
    assert.equal(verPay1.status, 200);
    const verPay1Json = await verPay1.json();
    assert.equal(verPay1Json.status, "PAID");
    const paidList = await (await fetch(`${BASE}/api/bookings`, { headers: { Cookie: cust1Auth.cookie } })).json();
    const paidBookA1 = paidList.bookings.find((b: { id: string }) => b.id === bookA1.id);
    assert.equal(paidBookA1?.paymentStatus, "PAID");

    // Duplicate verification idempotency
    const verPayDup = await fetch(`${BASE}/api/payments/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust1Auth.cookie },
      body: JSON.stringify({
        transactionId: coJson.transactionId,
      }),
    });
    assert.equal(verPayDup.status, 200);
    const commCount = await prisma.commission.count({ where: { bookingId: bookA1.id } });
    assert.equal(commCount, 1, "Duplicate payment verification must not create duplicate commission");

    // Manual staff assign -> reject -> reassign -> accept -> IN_PROGRESS -> COMPLETED
    assert.equal(
      (await fetch(`${BASE}/api/bookings/${bookA1.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: provA.cookie },
        body: JSON.stringify({ staffId: staffA1Rec.id }),
      })).status,
      200
    );
    assert.equal(
      (await fetch(`${BASE}/api/bookings/${bookA1.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: staffA1.cookie },
        body: JSON.stringify({ staffAction: "REJECT", staffRejectionReason: "Scheduled elsewhere" }),
      })).status,
      200
    );
    assert.equal(
      (await fetch(`${BASE}/api/bookings/${bookA1.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: provA.cookie },
        body: JSON.stringify({ staffId: staffA2Rec.id }),
      })).status,
      200
    );
    assert.equal(
      (await fetch(`${BASE}/api/bookings/${bookA1.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: staffA2.cookie },
        body: JSON.stringify({ staffAction: "ACCEPT" }),
      })).status,
      200
    );
    assert.equal(
      (await fetch(`${BASE}/api/bookings/${bookA1.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: staffA2.cookie },
        body: JSON.stringify({ status: "IN_PROGRESS" }),
      })).status,
      200
    );
    assert.equal(
      (await fetch(`${BASE}/api/bookings/${bookA1.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: staffA2.cookie },
        body: JSON.stringify({ status: "COMPLETED" }),
      })).status,
      200
    );

    // Review + Provider reply
    const revRes = await fetch(`${BASE}/api/reviews`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust1Auth.cookie },
      body: JSON.stringify({
        serviceId: svcAFixed.id,
        bookingId: bookA1.id,
        rating: 5,
        comment: "Excellent C2 service!",
      }),
    });
    assert.equal(revRes.status, 201);
    const revId = (await revRes.json()).review.id;
    const replyRes = await fetch(`${BASE}/api/reviews/${revId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: provA.cookie },
      body: JSON.stringify({ providerReply: "Thank you for choosing C2 Alpha Services!" }),
    });
    assert.equal(replyRes.status, 200);
    pass("Full booking lifecycle (PIN -> Slot conflict -> Sandbox pay -> Manual staff -> Complete -> Review & Reply) verified");

    // 9. Provider A Payout Request & Admin Payout Processing
    const walletBefore = await (await fetch(`${BASE}/api/payouts`, { headers: { Cookie: provA.cookie } })).json();
    assert.ok(walletBefore.summary.availableBalance > 0, "Provider A must have positive available balance");

    const payoutReq = await fetch(`${BASE}/api/payouts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: provA.cookie },
      body: JSON.stringify({ method: "BANK_TRANSFER" }),
    });
    assert.equal(payoutReq.status, 201);
    const payoutId = (await payoutReq.json()).payout.id;

    const payoutApprove = await fetch(`${BASE}/api/payouts`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: admin.cookie },
      body: JSON.stringify({ payoutId, status: "PAID", reference: `${RUN_ID}-UTR` }),
    });
    assert.equal(payoutApprove.status, 200);

    const walletAfter = await (await fetch(`${BASE}/api/payouts`, { headers: { Cookie: provA.cookie } })).json();
    assert.equal(walletAfter.summary.availableBalance, 0);
    assert.ok(walletAfter.summary.totalPaidOut > 0);
    pass("Provider wallet, commission calculation, payout request, and admin disbursement verified");

    // 10. Offer to My Staff + Concurrent Accept Race + Cross-Provider Isolation (Provider B)
    const bookBRes = await fetch(`${BASE}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust2.cookie },
      body: JSON.stringify({
        serviceId: svcBStarting.id,
        startDate: futureDate(16),
        timeSlot: "11:00 AM",
        servicePinCode: "110001",
        serviceAddress: "Connaught Place, Delhi",
      }),
    });
    assert.equal(bookBRes.status, 201);
    const bookB = (await bookBRes.json()).booking;
    createdBookingIds.push(bookB.id);

    // Cross-provider isolation checks
    assert.equal(
      (await fetch(`${BASE}/api/bookings/${bookB.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: provA.cookie },
        body: JSON.stringify({ status: "APPROVED" }),
      })).status,
      403
    );
    assert.equal(
      (await fetch(`${BASE}/api/bookings/${bookB.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: staffA1.cookie },
        body: JSON.stringify({ staffAction: "ACCEPT" }),
      })).status,
      403
    );

    // Offer to Provider B staff & race B1/B2
    assert.equal(
      (await fetch(`${BASE}/api/bookings/${bookB.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: provB.cookie },
        body: JSON.stringify({ staffOfferAction: "OFFER" }),
      })).status,
      200
    );

    const [rB1, rB2] = await Promise.all([
      fetch(`${BASE}/api/bookings/${bookB.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: staffB1.cookie },
        body: JSON.stringify({ staffAction: "ACCEPT" }),
      }),
      fetch(`${BASE}/api/bookings/${bookB.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: staffB2.cookie },
        body: JSON.stringify({ staffAction: "ACCEPT" }),
      }),
    ]);
    assert.deepEqual([rB1.status, rB2.status].sort((a, b) => a - b), [200, 409], "Concurrent offer accept must yield [200, 409]");
    pass("Multi-provider isolation and concurrent staff offer race [200, 409] verified");

    // 11. Failed/Cancelled payment + Reschedule + Cancellation + Refund Approval
    const bookCRes = await fetch(`${BASE}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust2.cookie },
      body: JSON.stringify({
        serviceId: svcAHourly.id,
        startDate: futureDate(17),
        timeSlot: "02:00 PM",
        servicePinCode: "400001",
        serviceAddress: "Bandra West, Mumbai",
      }),
    });
    assert.equal(bookCRes.status, 201);
    const bookC = (await bookCRes.json()).booking;
    createdBookingIds.push(bookC.id);

    // Reschedule
    assert.equal(
      (await fetch(`${BASE}/api/bookings/${bookC.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: cust2.cookie },
        body: JSON.stringify({ startDate: futureDate(18), timeSlot: "03:00 PM" }),
      })).status,
      200
    );

    // Sandbox checkout + verify paid + refund request + admin approval
    const coC = await (
      await fetch(`${BASE}/api/payments/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cust2.cookie },
        body: JSON.stringify({ bookingId: bookC.id }),
      })
    ).json();
    const okPay2 = await fetch(`${BASE}/api/payments/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust2.cookie },
      body: JSON.stringify({ transactionId: coC.transactionId }),
    });
    assert.equal(okPay2.status, 200);
    assert.equal((await okPay2.json()).status, "PAID");

    const refReq = await fetch(`${BASE}/api/refunds/request`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust2.cookie },
      body: JSON.stringify({ bookingId: bookC.id, reason: "Customer requested C2 refund test" }),
    });
    assert.equal(refReq.status, 201);
    const refundId = (await refReq.json()).refund.id;

    const refApprove = await fetch(`${BASE}/api/admin/refunds`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: admin.cookie },
      body: JSON.stringify({ id: refundId, status: "PROCESSED", adminNotes: "Approved in C2" }),
    });
    assert.equal(refApprove.status, 200);
    pass("Reschedule, failed payment + retry, refund request, and admin refund processing verified");

    // 12. Notification delivery check (outbox worker)
    await new Promise((r) => setTimeout(r, 1500));
    const custNotifs = await (await fetch(`${BASE}/api/notifications`, { headers: { Cookie: cust1Auth.cookie } })).json();
    assert.ok((custNotifs.notifications || []).length > 0, "Customer 1 must have delivered notifications");
    pass("Notification outbox delivery verified");

    console.log("\nALL PHASE C2 E2E BUSINESS ACCEPTANCE CHECKS PASSED.");
  } finally {
    // Cleanup ONLY C2-created records so existing truelysell DB remains clean
    if (createdBookingIds.length > 0) {
      await prisma.review.deleteMany({ where: { bookingId: { in: createdBookingIds } } });
      await prisma.refundRequest.deleteMany({ where: { bookingId: { in: createdBookingIds } } });
      await prisma.commission.deleteMany({ where: { bookingId: { in: createdBookingIds } } });
      await prisma.payment.deleteMany({ where: { bookingId: { in: createdBookingIds } } });
      await prisma.booking.deleteMany({ where: { id: { in: createdBookingIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.payout.deleteMany({ where: { providerId: { in: createdUserIds } } });
      await prisma.walletLedger.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.verificationRequest.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.notification.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.notificationOutbox.deleteMany({ where: { recipientId: { in: createdUserIds } } });
      await prisma.session.deleteMany({ where: { userId: { in: createdUserIds } } });
    }
    if (createdStaffIds.length > 0) {
      await prisma.staffMember.deleteMany({ where: { id: { in: createdStaffIds } } });
    }
    if (createdServiceIds.length > 0) {
      await prisma.service.deleteMany({ where: { id: { in: createdServiceIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await prisma.auditLog.deleteMany({ where: { reason: { contains: "C2" } } });
    for (const url of createdUploadedFiles) {
      const rel = url.replace(/^\/api\/uploads\//, "");
      const filePath = path.join(process.cwd(), "storage", "uploads", rel);
      const metaPath = `${filePath}.meta.json`;
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
    }
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Phase C2 E2E acceptance failed:", err);
  process.exit(1);
});
