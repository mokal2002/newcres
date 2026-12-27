import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import {
  enqueueOutboxEvents,
  processOutboxBatch,
  recoverAbandonedOutboxEvents,
} from "../src/lib/notifications-outbox";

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
const ORIGIN = new URL(BASE).origin;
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
  const createdOutboxKeys: string[] = [];

  try {
    const cust1 = await login("qa-customer-1@crescent.local");
    const provA = await login("qa-provider-a@crescent.local");
    const provB = await login("qa-provider-b@crescent.local");
    const staffA1 = await login("qa-staff-a1@crescent.local");
    const admin = await login("qa-admin@crescent.local");

    const svcClean = await prisma.service.findUniqueOrThrow({ where: { slug: "qa-deep-clean-service" } });

    // 1. Transaction rollback integrity: failed booking transaction creates neither booking nor outbox
    const rollbackBookNum = `TS-RB-${Date.now().toString().slice(-5)}`;
    const rollbackKey = `test:rollback:${rollbackBookNum}`;
    await assert.rejects(
      () =>
        prisma.$transaction(async (tx) => {
          const b = await tx.booking.create({
            data: {
              bookingNumber: rollbackBookNum,
              serviceId: svcClean.id,
              customerId: cust1.user.id,
              providerId: provA.user.id,
              startDate: new Date(Date.now() + 85 * 86_400_000),
              timeSlot: "09:00 AM",
              totalPrice: 1200,
              platformFee: 120,
              providerEarnings: 1080,
            },
          });
          await enqueueOutboxEvents(tx, [
            {
              idempotencyKey: rollbackKey,
              eventType: "TEST_ROLLBACK",
              recipientId: provA.user.id,
              title: "Should Roll Back",
              body: "Should not persist",
            },
          ]);
          void b;
          throw new Error("SIMULATED_TX_FAILURE");
        }),
      /SIMULATED_TX_FAILURE/
    );
    const rbBooking = await prisma.booking.findUnique({ where: { bookingNumber: rollbackBookNum } });
    const rbOutbox = await prisma.notificationOutbox.findUnique({ where: { idempotencyKey: rollbackKey } });
    assert.equal(rbBooking, null, "Rolled-back transaction must not persist booking");
    assert.equal(rbOutbox, null, "Rolled-back transaction must not persist outbox row");
    pass("Transaction rollback atomically discards both business record and outbox event");

    // 2. End-to-end API booking creates durable outbox SENT + Notification
    let fd = new Date(Date.now() + (82 + Math.floor(Math.random() * 5)) * 86_400_000);
    while (fd.getUTCDay() === 0 || fd.getUTCDay() === 6) {
      fd = new Date(fd.getTime() + 86_400_000);
    }
    const futureDate = fd.toISOString().slice(0, 10);
    const bRes = await fetch(`${BASE}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: cust1.cookie },
      body: JSON.stringify({
        serviceId: svcClean.id,
        startDate: futureDate,
        timeSlot: "09:00 AM",
        servicePinCode: "400001",
      }),
    });
    assert.equal(bRes.status, 201);
    const createdBooking = (await bRes.json()).booking;
    createdBookingIds.push(createdBooking.id);
    const apiOutboxKey = `booking:created:${createdBooking.id}:provider:${provA.user.id}`;
    createdOutboxKeys.push(apiOutboxKey);

    const outboxRow = await prisma.notificationOutbox.findUnique({ where: { idempotencyKey: apiOutboxKey } });
    assert.ok(outboxRow, "API booking must create outbox record");
    assert.equal(outboxRow.status, "SENT");
    const linkedNotif = await prisma.notification.findUnique({ where: { outboxId: outboxRow.id } });
    assert.ok(linkedNotif, "Notification must link atomically to outboxId");
    assert.equal(linkedNotif.userId, provA.user.id);
    pass("POST /api/bookings persists durable NotificationOutbox -> SENT + Notification");

    // 3. Idempotency & concurrent workers never create duplicates
    const dupKey = `test:dup:${Date.now()}`;
    createdOutboxKeys.push(dupKey);
    await prisma.$transaction(async (tx) => {
      await enqueueOutboxEvents(tx, [
        {
          idempotencyKey: dupKey,
          eventType: "TEST_CONCURRENT",
          recipientId: cust1.user.id,
          title: "Idempotent Alert",
          body: "Should be delivered exactly once",
          link: "/dashboard?tab=notifications",
        },
        {
          idempotencyKey: dupKey,
          eventType: "TEST_CONCURRENT",
          recipientId: cust1.user.id,
          title: "Idempotent Alert",
          body: "Duplicate enqueue skipped",
          link: "/dashboard?tab=notifications",
        },
      ]);
    });

    const dupRow = await prisma.notificationOutbox.findUniqueOrThrow({ where: { idempotencyKey: dupKey } });
    await Promise.all([
      processOutboxBatch({ idempotencyKeys: [dupKey] }),
      processOutboxBatch({ idempotencyKeys: [dupKey] }),
    ]);
    const notifCount = await prisma.notification.count({ where: { outboxId: dupRow.id } });
    assert.equal(notifCount, 1, "Concurrent workers must create exactly 1 Notification");
    pass("Idempotency key + FOR UPDATE SKIP LOCKED + outboxId @unique prevent duplicates under concurrency");

    // 4. Temporary failure -> RETRY -> nextRetryAt respected -> DEAD after maxAttempts
    const retryKey = `test:retry:${Date.now()}`;
    createdOutboxKeys.push(retryKey);
    await enqueueOutboxEvents(prisma, [
      {
        idempotencyKey: retryKey,
        eventType: "TEST_RETRY",
        recipientId: cust1.user.id,
        title: "Retry Test",
        body: "Testing exponential backoff",
        maxAttempts: 2,
      },
    ]);

    const r1 = await processOutboxBatch({
      idempotencyKeys: [retryKey],
      customDeliver: async () => {
        throw new Error("Simulated transient error");
      },
    });
    assert.equal(r1.retried, 1);
    const afterR1 = await prisma.notificationOutbox.findUniqueOrThrow({ where: { idempotencyKey: retryKey } });
    assert.equal(afterR1.status, "RETRY");
    assert.equal(afterR1.attemptCount, 1);
    assert.ok(afterR1.nextRetryAt.getTime() > Date.now(), "nextRetryAt must be in the future");

    // Before nextRetryAt elapses, worker must NOT claim it
    const rEarly = await processOutboxBatch({ idempotencyKeys: [retryKey] });
    assert.equal(rEarly.claimed, 0, "Worker must respect nextRetryAt backoff window");

    // Fast-forward nextRetryAt and fail attempt #2 -> moves to DEAD
    await prisma.notificationOutbox.update({
      where: { id: afterR1.id },
      data: { nextRetryAt: new Date(Date.now() - 1000) },
    });
    const r2 = await processOutboxBatch({
      idempotencyKeys: [retryKey],
      customDeliver: async () => {
        throw new Error("Permanent failure");
      },
    });
    assert.equal(r2.dead, 1);
    const afterR2 = await prisma.notificationOutbox.findUniqueOrThrow({ where: { idempotencyKey: retryKey } });
    assert.equal(afterR2.status, "DEAD");
    assert.equal(afterR2.attemptCount, 2);
    pass("Temporary failures schedule exponential backoff retries and move exhausted events to DEAD");

    // 5. Recover abandoned PROCESSING lease
    const leaseKey = `test:lease:${Date.now()}`;
    createdOutboxKeys.push(leaseKey);
    const stuck = await prisma.notificationOutbox.create({
      data: {
        idempotencyKey: leaseKey,
        eventType: "TEST_LEASE",
        recipientId: cust1.user.id,
        title: "Recovered Alert",
        body: "Recovered from crashed worker",
        status: "PROCESSING",
        lockedAt: new Date(Date.now() - 300_000),
      },
    });
    const recoveredCount = await recoverAbandonedOutboxEvents(120_000);
    assert.ok(recoveredCount >= 1);
    const rLease = await processOutboxBatch({ idempotencyKeys: [leaseKey] });
    assert.equal(rLease.sent, 1);
    const afterLease = await prisma.notificationOutbox.findUniqueOrThrow({ where: { id: stuck.id } });
    assert.equal(afterLease.status, "SENT");
    pass("Abandoned PROCESSING events recovered and delivered cleanly");

    // 6. Admin outbox diagnostic endpoint & multi-provider RBAC isolation
    const unauthOutbox = await fetch(`${BASE}/api/admin/outbox`);
    assert.equal(unauthOutbox.status, 401);
    const provOutbox = await fetch(`${BASE}/api/admin/outbox`, { headers: { Cookie: provA.cookie } });
    assert.equal(provOutbox.status, 403);
    const admOutbox = await fetch(`${BASE}/api/admin/outbox`, { headers: { Cookie: admin.cookie } });
    assert.equal(admOutbox.status, 200);
    const admJson = await admOutbox.json();
    assert.ok(typeof admJson.counts.SENT === "number");

    // Multi-provider notification isolation: Provider B & Staff A1 do NOT see Provider A's booking alert
    const provBNotifs = await (await fetch(`${BASE}/api/notifications`, { headers: { Cookie: provB.cookie } })).json();
    assert.ok(
      !(provBNotifs.notifications || []).some((n: { id: string }) => n.id === linkedNotif.id),
      "Provider B must never see Provider A notifications"
    );
    const staffANotifs = await (await fetch(`${BASE}/api/notifications`, { headers: { Cookie: staffA1.cookie } })).json();
    assert.ok(
      !(staffANotifs.notifications || []).some((n: { id: string }) => n.id === linkedNotif.id),
      "Staff A1 must not see Provider A owner-only notifications"
    );
    pass("Admin outbox diagnostic API (401/403/200) and multi-provider notification isolation verified");

    console.log("\nNOTIFICATION OUTBOX QA SUMMARY: All 6 targeted test groups passed.");
  } finally {
    if (createdOutboxKeys.length > 0) {
      const rows = await prisma.notificationOutbox.findMany({
        where: { idempotencyKey: { in: createdOutboxKeys } },
        select: { id: true },
      });
      const ids = rows.map((r) => r.id);
      if (ids.length > 0) {
        await prisma.notification.deleteMany({ where: { outboxId: { in: ids } } });
        await prisma.notificationOutbox.deleteMany({ where: { id: { in: ids } } });
      }
    }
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
