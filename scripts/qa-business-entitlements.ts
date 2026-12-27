import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const BASE = process.env.QA_BASE_URL || "http://localhost:3000";
const ORIGIN = new URL(BASE).origin;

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
const RUN_ID = `e2-${Date.now()}`;

function pass(msg: string) {
  console.log(`[PASS] ${msg}`);
}

async function login(email: string) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN },
    body: JSON.stringify({ email, password: PASS }),
  });
  const text = await res.text();
  assert.equal(res.status, 200, `Login failed for ${email}: ${res.status} ${text}`);
  const cookie = (res.headers.get("set-cookie") || "").split(";")[0];
  return { cookie, user: JSON.parse(text).user as { id: string; email: string; role: string } };
}

async function registerProvider(suffix: string) {
  const res = await fetch(`${BASE}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN },
    body: JSON.stringify({
      firstName: "E2",
      lastName: suffix,
      email: `${RUN_ID}-${suffix}@crescent.local`,
      password: PASS,
      role: "PROVIDER",
      businessName: `E2 Biz ${suffix}`,
    }),
  });
  const text = await res.text();
  assert.equal(res.status, 201, `Register failed: ${res.status} ${text}`);
  const cookie = (res.headers.get("set-cookie") || "").split(";")[0];
  return { cookie, user: JSON.parse(text).user as { id: string; email: string } };
}

async function main() {
  const createdUserIds: string[] = [];
  const createdServiceIds: string[] = [];
  const createdPlanIds: string[] = [];

  try {
    const admin = await login("qa-admin@crescent.local");
    const superAdmin = await login("qa-superadmin@crescent.local");
    const cust1 = await login("qa-customer-1@crescent.local");
    const cats = await (await fetch(`${BASE}/api/categories`)).json();
    const catId = cats.categories[0].id as string;

    const prov1 = await registerProvider("p1");
    const prov2 = await registerProvider("p2");
    createdUserIds.push(prov1.user.id, prov2.user.id);

    // 1. Provider Verification Enforcement
    const draftRes = await fetch(`${BASE}/api/services`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov1.cookie },
      body: JSON.stringify({
        title: `${RUN_ID} Draft Svc`,
        categoryId: catId,
        description: "Unverified provider draft service for Phase E2 verification testing.",
        price: 500,
        pricingType: "FIXED",
        status: "DRAFT",
      }),
    });
    assert.equal(draftRes.status, 201, "Unverified provider must be allowed to save a draft");
    const draftSvc = (await draftRes.json()).service;
    createdServiceIds.push(draftSvc.id);
    assert.equal(draftSvc.status, "DRAFT");

    // Direct API publish bypass must be rejected (403)
    const pubPost = await fetch(`${BASE}/api/services`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov1.cookie },
      body: JSON.stringify({
        title: `${RUN_ID} Direct Publish`,
        categoryId: catId,
        description: "Attempting direct publish while unverified must fail with 403.",
        price: 500,
        status: "PUBLISHED",
      }),
    });
    assert.equal(pubPost.status, 403, "Unverified provider cannot publish via POST");

    const pubPatch = await fetch(`${BASE}/api/services/${draftSvc.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov1.cookie },
      body: JSON.stringify({ status: "PUBLISHED" }),
    });
    assert.equal(pubPatch.status, 403, "Unverified provider cannot publish via PATCH");

    // Verification request -> RESUBMISSION_REQUIRED -> resubmit -> APPROVED
    const vr1 = await fetch(`${BASE}/api/provider/verification`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov1.cookie },
      body: JSON.stringify({ documentType: "ID_CARD", documentUrl: "/api/uploads/verifications/e2-mock.pdf" }),
    });
    assert.equal(vr1.status, 201);
    const vr1Id = (await vr1.json()).request.id;

    // Missing reviewNotes on RESUBMISSION_REQUIRED -> 400
    assert.equal(
      (
        await fetch(`${BASE}/api/admin/verifications`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: admin.cookie },
          body: JSON.stringify({ id: vr1Id, status: "RESUBMISSION_REQUIRED" }),
        })
      ).status,
      400
    );

    assert.equal(
      (
        await fetch(`${BASE}/api/admin/verifications`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: admin.cookie },
          body: JSON.stringify({ id: vr1Id, status: "RESUBMISSION_REQUIRED", reviewNotes: "Upload clearer copy" }),
        })
      ).status,
      200
    );

    const vr1Status = await (await fetch(`${BASE}/api/provider/verification`, { headers: { Cookie: prov1.cookie } })).json();
    assert.equal(vr1Status.requests[0].status, "RESUBMISSION_REQUIRED");
    assert.equal(vr1Status.requests[0].reviewNotes, "Upload clearer copy");

    const vr2 = await fetch(`${BASE}/api/provider/verification`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov1.cookie },
      body: JSON.stringify({ documentType: "BUSINESS_LICENSE", documentUrl: "/api/uploads/verifications/e2-clear.pdf" }),
    });
    assert.equal(vr2.status, 201);
    const vr2Id = (await vr2.json()).request.id;

    assert.equal(
      (
        await fetch(`${BASE}/api/admin/verifications`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: admin.cookie },
          body: JSON.stringify({ id: vr2Id, status: "APPROVED", reviewNotes: "Approved" }),
        })
      ).status,
      200
    );

    // Now prov1 can publish the draft!
    const pubNow = await fetch(`${BASE}/api/services/${draftSvc.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov1.cookie },
      body: JSON.stringify({ status: "PUBLISHED" }),
    });
    assert.equal(pubNow.status, 200);
    assert.equal((await pubNow.json()).service.status, "PUBLISHED");
    pass("Provider verification enforcement (draft allowed, publish blocked, resubmission feedback, approve unlocks) verified");

    // 2. Subscription Entitlements, Concurrency Lock, Archive/Restore & Expiry
    const plan = await prisma.membershipPlan.create({
      data: {
        name: `${RUN_ID} Plan 3`,
        slug: `${RUN_ID}-plan-3`,
        price: 499,
        durationDays: 30,
        maxServices: 3,
        isActive: true,
      },
    });
    createdPlanIds.push(plan.id);

    await prisma.user.update({ where: { id: prov2.user.id }, data: { isVerifiedProvider: true } });
    const sub = await prisma.providerSubscription.create({
      data: {
        providerId: prov2.user.id,
        planId: plan.id,
        status: "ACTIVE",
        startsAt: new Date(Date.now() - 86_400_000),
        endsAt: new Date(Date.now() + 30 * 86_400_000),
      },
    });

    const createSvc = (title: string) =>
      fetch(`${BASE}/api/services`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov2.cookie },
        body: JSON.stringify({
          title,
          categoryId: catId,
          description: "Subscription entitlement test service description (>= 20 chars).",
          price: 750,
          status: "PUBLISHED",
        }),
      });

    // Create 2 services (used = 2 of 3)
    for (const n of [1, 2]) {
      const r = await createSvc(`${RUN_ID} Sub Svc ${n}`);
      assert.equal(r.status, 201);
      createdServiceIds.push((await r.json()).service.id);
    }

    // Concurrent race for slot #3: 2 simultaneous creates -> exactly [201, 403]
    const [race1, race2] = await Promise.all([
      createSvc(`${RUN_ID} Race Svc A`),
      createSvc(`${RUN_ID} Race Svc B`),
    ]);
    const raceStatuses = [race1.status, race2.status].sort((a, b) => a - b);
    assert.deepEqual(raceStatuses, [201, 403], `Concurrent create at limit-1 must yield [201, 403], got ${raceStatuses}`);
    const winnerSvc = race1.status === 201 ? (await race1.json()).service : (await race2.json()).service;
    createdServiceIds.push(winnerSvc.id);

    // Archive winnerSvc -> releases slot -> new create succeeds
    assert.equal(
      (
        await fetch(`${BASE}/api/services/${winnerSvc.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov2.cookie },
          body: JSON.stringify({ status: "ARCHIVED" }),
        })
      ).status,
      200
    );
    const slot3Again = await createSvc(`${RUN_ID} Slot 3 Refill`);
    assert.equal(slot3Again.status, 201);
    createdServiceIds.push((await slot3Again.json()).service.id);

    // Restoring archived winnerSvc now exceeds limit (3/3) -> 403
    assert.equal(
      (
        await fetch(`${BASE}/api/services/${winnerSvc.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: prov2.cookie },
          body: JSON.stringify({ status: "PUBLISHED" }),
        })
      ).status,
      403
    );

    // Expired subscription blocks new creation
    await prisma.providerSubscription.update({
      where: { id: sub.id },
      data: { endsAt: new Date(Date.now() - 1000) },
    });
    const expCreate = await createSvc(`${RUN_ID} Expired Create`);
    assert.equal(expCreate.status, 403, "Expired subscription must block new service creation");

    // Future startsAt blocks new creation
    await prisma.providerSubscription.update({
      where: { id: sub.id },
      data: {
        startsAt: new Date(Date.now() + 86_400_000),
        endsAt: new Date(Date.now() + 10 * 86_400_000),
      },
    });
    const futCreate = await createSvc(`${RUN_ID} Future Create`);
    assert.equal(futCreate.status, 403, "Future subscription start date must block creation");
    pass("Subscription maxServices, concurrency lock [201, 403], archive/restore, expiry & future start verified");

    // 3. Commission Validation (SUPER_ADMIN only) & Unverified Provider Booking Block
    const admComm = await fetch(`${BASE}/api/admin/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: admin.cookie },
      body: JSON.stringify({ commissionRate: { rate: 15 } }),
    });
    assert.equal(admComm.status, 403, "ADMIN must be rejected when changing commissionRate");

    const badComm = await fetch(`${BASE}/api/admin/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: superAdmin.cookie },
      body: JSON.stringify({ commissionRate: { rate: 150 } }),
    });
    assert.equal(badComm.status, 400, "Invalid commissionRate > 100 must be rejected");

    // Unverified provider cannot accept new bookings
    await prisma.user.update({ where: { id: prov1.user.id }, data: { isVerifiedProvider: false } });
    const blockedBook = await fetch(`${BASE}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: cust1.cookie },
      body: JSON.stringify({
        serviceId: draftSvc.id,
        startDate: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10),
        timeSlot: "09:00 AM",
      }),
    });
    assert.equal(blockedBook.status, 403, "Unverified provider service must reject new bookings");
    pass("Commission range validation and unverified provider booking rejection verified");

    console.log("\nALL PHASE E2 BUSINESS ENTITLEMENTS QA CHECKS PASSED.");
  } finally {
    if (createdServiceIds.length > 0) {
      await prisma.service.deleteMany({ where: { id: { in: createdServiceIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.verificationRequest.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.providerSubscription.deleteMany({ where: { providerId: { in: createdUserIds } } });
      await prisma.session.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    if (createdPlanIds.length > 0) {
      await prisma.membershipPlan.deleteMany({ where: { id: { in: createdPlanIds } } });
    }
    await prisma.auditLog.deleteMany({ where: { entityId: { in: createdUserIds } } });
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Phase E2 QA failed:", err);
  process.exit(1);
});
