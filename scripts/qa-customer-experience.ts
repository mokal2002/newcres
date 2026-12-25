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
const RUN_ID = `c3-${Date.now()}`;

function pass(msg: string) {
  console.log(`[PASS] ${msg}`);
}

async function login(email: string) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASS }),
  });
  const text = await res.text();
  assert.equal(res.status, 200, `Login failed for ${email}: ${res.status} ${text}`);
  const cookie = (res.headers.get("set-cookie") || "").split(";")[0];
  assert.ok(cookie.includes("truelysell_session="), `Missing session cookie for ${email}`);
  return { cookie, user: JSON.parse(text).user as { id: string; role: string; email: string } };
}

async function main() {
  const createdAddressIds: string[] = [];
  const createdBookingIds: string[] = [];
  const createdServiceIds: string[] = [];

  try {
    const [cust1, cust2, provA, provB, staffA1, admin] = await Promise.all([
      login("qa-customer-1@crescent.local"),
      login("qa-customer-2@crescent.local"),
      login("qa-provider-a@crescent.local"),
      login("qa-provider-b@crescent.local"),
      login("qa-staff-a1@crescent.local"),
      login("qa-admin@crescent.local"),
    ]);

    // 1. Saved Address CRUD + PIN Validation + Default Uniqueness + IDOR
    const badPinRes = await fetch(`${BASE}/api/addresses`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust1.cookie },
      body: JSON.stringify({
        label: "Home",
        houseNumber: "101",
        street: "Marine Drive",
        city: "Mumbai",
        state: "Maharashtra",
        pinCode: "012345",
      }),
    });
    assert.equal(badPinRes.status, 400, "Invalid Indian PIN starting with 0 must be rejected");

    const homeRes = await fetch(`${BASE}/api/addresses`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust1.cookie },
      body: JSON.stringify({
        label: "Home",
        recipientName: "QA Customer 1",
        phone: "+91 9876543210",
        houseNumber: "Flat 402",
        building: "Sea View Towers",
        street: "Marine Drive",
        landmark: "Near Air India",
        city: "Mumbai",
        state: "Maharashtra",
        pinCode: "400001",
        instructions: "Ring bell twice",
        isDefault: false,
      }),
    });
    assert.equal(homeRes.status, 201);
    const homeAddr = (await homeRes.json()).address;
    createdAddressIds.push(homeAddr.id);
    assert.equal(homeAddr.isDefault, true, "First saved address must auto-default");

    const workRes = await fetch(`${BASE}/api/addresses`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust1.cookie },
      body: JSON.stringify({
        label: "Work",
        houseNumber: "Suite 900",
        street: "Nariman Point",
        city: "Mumbai",
        state: "Maharashtra",
        pinCode: "400021",
        isDefault: true,
      }),
    });
    assert.equal(workRes.status, 201);
    const workAddr = (await workRes.json()).address;
    createdAddressIds.push(workAddr.id);
    assert.equal(workAddr.isDefault, true);

    // Verify at most one default address in DB
    const defaultCount = await prisma.customerAddress.count({
      where: { userId: cust1.user.id, isDefault: true },
    });
    assert.equal(defaultCount, 1, "Customer must never have more than 1 default address");

    // Cross-customer IDOR protection
    assert.equal(
      (
        await fetch(`${BASE}/api/addresses/${homeAddr.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Cookie: cust2.cookie },
          body: JSON.stringify({ label: "Hijacked" }),
        })
      ).status,
      404
    );
    assert.equal(
      (
        await fetch(`${BASE}/api/addresses/${homeAddr.id}`, {
          method: "DELETE",
          headers: { Cookie: cust2.cookie },
        })
      ).status,
      404
    );

    // Switch default back to Home
    const setDefHome = await fetch(`${BASE}/api/addresses/${homeAddr.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cust1.cookie },
      body: JSON.stringify({ isDefault: true }),
    });
    assert.equal(setDefHome.status, 200);
    assert.equal(
      await prisma.customerAddress.count({ where: { userId: cust1.user.id, isDefault: true } }),
      1
    );
    pass("Saved address CRUD, PIN validation, IDOR protection, and single-default invariant verified");

    // 2. Create isolated service for Provider A (PIN 400001 only) & book using saved Home address
    const cats = await (await fetch(`${BASE}/api/categories`)).json();
    const svcRes = await fetch(`${BASE}/api/services`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: provA.cookie },
      body: JSON.stringify({
        title: `${RUN_ID} Saved Address Service`,
        categoryId: cats.categories[0].id,
        description: "Service for Phase C3 saved address snapshot and booking detail verification.",
        price: 999,
        pricingType: "FIXED",
        durationMinutes: 60,
        city: "Mumbai",
        country: "India",
        servicePinCodes: ["400001"],
        isPublished: true,
      }),
    });
    assert.equal(svcRes.status, 201);
    const svc = (await svcRes.json()).service;
    createdServiceIds.push(svc.id);

    // Booking with Work address (400021) must fail PIN check
    const badAreaBook = await fetch(`${BASE}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust1.cookie },
      body: JSON.stringify({
        serviceId: svc.id,
        startDate: new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10),
        timeSlot: "10:30 AM",
        savedAddressId: workAddr.id,
      }),
    });
    assert.equal(badAreaBook.status, 400, "Saved address outside service PIN must be rejected");

    // Booking with Home address (400001) must succeed and snapshot complete address
    const bookRes = await fetch(`${BASE}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust1.cookie },
      body: JSON.stringify({
        serviceId: svc.id,
        startDate: new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10),
        timeSlot: "10:30 AM",
        savedAddressId: homeAddr.id,
      }),
    });
    assert.equal(bookRes.status, 201);
    const booking = (await bookRes.json()).booking;
    createdBookingIds.push(booking.id);
    const originalAddr = booking.serviceAddress;
    assert.ok(originalAddr.includes("Flat 402"), "Snapshot must include houseNumber");
    assert.ok(originalAddr.includes("Marine Drive"), "Snapshot must include street");
    assert.equal(booking.servicePinCode, "400001");

    // Edit and then delete Home address; historical booking must retain original snapshot
    const editHome = await fetch(`${BASE}/api/addresses/${homeAddr.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cust1.cookie },
      body: JSON.stringify({ houseNumber: "Flat 999", street: "New Edited Road" }),
    });
    assert.equal(editHome.status, 200);

    const delHome = await fetch(`${BASE}/api/addresses/${homeAddr.id}`, {
      method: "DELETE",
      headers: { Cookie: cust1.cookie },
    });
    assert.equal(delHome.status, 200);

    const custDetailAfterDel = await (
      await fetch(`${BASE}/api/bookings/${booking.id}`, { headers: { Cookie: cust1.cookie } })
    ).json();
    assert.equal(
      custDetailAfterDel.booking.serviceAddress,
      originalAddr,
      "Historical booking must keep original address snapshot after edit & delete"
    );
    pass("Booking address snapshot immutability after address edit and delete verified");

    // 3. Dedicated GET /api/bookings/[id] Access Control & Offered Staff Privacy
    assert.equal((await fetch(`${BASE}/api/bookings/${booking.id}`)).status, 401);
    assert.equal(
      (await fetch(`${BASE}/api/bookings/${booking.id}`, { headers: { Cookie: cust2.cookie } })).status,
      403
    );
    assert.equal(
      (await fetch(`${BASE}/api/bookings/${booking.id}`, { headers: { Cookie: provB.cookie } })).status,
      403
    );
    assert.equal(
      (await fetch(`${BASE}/api/bookings/${booking.id}`, { headers: { Cookie: staffA1.cookie } })).status,
      403,
      "Unassigned staff must not see booking before offer/assignment"
    );

    const provDetail = await fetch(`${BASE}/api/bookings/${booking.id}`, {
      headers: { Cookie: provA.cookie },
    });
    assert.equal(provDetail.status, 200);
    assert.equal((await provDetail.json()).booking.serviceAddress, originalAddr);

    const adminDetail = await fetch(`${BASE}/api/bookings/${booking.id}`, {
      headers: { Cookie: admin.cookie },
    });
    assert.equal(adminDetail.status, 200);

    // Offer to staff -> Staff A1 sees masked details before acceptance
    assert.equal(
      (
        await fetch(`${BASE}/api/bookings/${booking.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Cookie: provA.cookie },
          body: JSON.stringify({ staffOfferAction: "OFFER" }),
        })
      ).status,
      200
    );

    const offeredDetailRes = await fetch(`${BASE}/api/bookings/${booking.id}`, {
      headers: { Cookie: staffA1.cookie },
    });
    assert.equal(offeredDetailRes.status, 200);
    const offeredDetail = await offeredDetailRes.json();
    assert.equal(offeredDetail.accessContext.customerContactMasked, true);
    assert.equal(offeredDetail.booking.customer.email, null);
    assert.equal(offeredDetail.booking.customer.phone, null);
    assert.equal(offeredDetail.booking.serviceAddress, null);
    assert.equal(offeredDetail.booking.servicePinCode, "400001");

    // Staff A1 accepts -> full address & customer details become visible
    assert.equal(
      (
        await fetch(`${BASE}/api/bookings/${booking.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Cookie: staffA1.cookie },
          body: JSON.stringify({ staffAction: "ACCEPT" }),
        })
      ).status,
      200
    );
    const acceptedDetail = await (
      await fetch(`${BASE}/api/bookings/${booking.id}`, { headers: { Cookie: staffA1.cookie } })
    ).json();
    assert.equal(acceptedDetail.accessContext.customerContactMasked, false);
    assert.equal(acceptedDetail.booking.serviceAddress, originalAddr);
    pass("GET /api/bookings/[id] RBAC, IDOR 403, and offered-staff privacy masking verified");

    console.log("\nALL PHASE C3 CUSTOMER EXPERIENCE QA CHECKS PASSED.");
  } finally {
    if (createdBookingIds.length > 0) {
      await prisma.booking.deleteMany({ where: { id: { in: createdBookingIds } } });
    }
    if (createdServiceIds.length > 0) {
      await prisma.service.deleteMany({ where: { id: { in: createdServiceIds } } });
    }
    if (createdAddressIds.length > 0) {
      await prisma.customerAddress.deleteMany({ where: { id: { in: createdAddressIds } } });
    }
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Phase C3 QA failed:", err);
  process.exit(1);
});
