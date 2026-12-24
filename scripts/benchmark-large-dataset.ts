import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const BASE = process.env.QA_BASE_URL || "http://localhost:3000";
const QA_PASS = process.env.QA_SEED_PASSWORD || "CrescentScaleB4!2026";

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(2));
}

async function seedScaleDataset() {
  const hash = await bcrypt.hash(QA_PASS, 4); // fast hash for synthetic load data only
  const admin = await prisma.user.findUniqueOrThrow({ where: { email: "qa-admin@crescent.local" } });
  const cat = await prisma.category.findFirstOrThrow();

  // 2,000 synthetic users (1,500 customers + 500 providers)
  const userRows = [];
  for (let i = 0; i < 2000; i++) {
    const isProv = i < 500;
    userRows.push({
      id: `scale-user-${i}`,
      email: `scale-${i}@synthetic.local`,
      passwordHash: hash,
      name: `Scale User ${i}`,
      role: isProv ? ("PROVIDER" as const) : ("CUSTOMER" as const),
      businessName: isProv ? `Scale Business ${i}` : null,
      isActive: true,
      isVerifiedProvider: isProv,
      walletBalance: isProv ? 2500 : 100,
      createdAt: new Date(Date.now() - (i % 60) * 86_400_000),
    });
  }
  await prisma.user.createMany({ data: userRows, skipDuplicates: true });

  // 500 staff
  const staffRows = [];
  for (let i = 0; i < 500; i++) {
    staffRows.push({
      id: `scale-staff-${i}`,
      providerId: `scale-user-${i % 500}`,
      name: `Scale Staff ${i}`,
      email: `scale-staff-${i}@synthetic.local`,
      role: "Technician",
      isActive: true,
    });
  }
  await prisma.staffMember.createMany({ data: staffRows, skipDuplicates: true });

  // 2,000 services
  const serviceRows = [];
  for (let i = 0; i < 2000; i++) {
    serviceRows.push({
      id: `scale-svc-${i}`,
      title: `Scale Service ${i}`,
      slug: `scale-service-${i}`,
      description: `Synthetic scale service description ${i}`,
      price: 500 + (i % 10) * 100,
      categoryId: cat.id,
      providerId: `scale-user-${i % 500}`,
      city: i % 2 === 0 ? "Mumbai" : "Pune",
      status: "PUBLISHED" as const,
      createdAt: new Date(Date.now() - (i % 45) * 86_400_000),
    });
  }
  await prisma.service.createMany({ data: serviceRows, skipDuplicates: true });

  // 4,000 bookings
  const bookingRows = [];
  for (let i = 0; i < 4000; i++) {
    const isPaid = i % 3 !== 0;
    bookingRows.push({
      id: `scale-bk-${i}`,
      bookingNumber: `SC-${String(i).padStart(6, "0")}`,
      serviceId: `scale-svc-${i % 2000}`,
      customerId: `scale-user-${500 + (i % 1500)}`,
      providerId: `scale-user-${i % 500}`,
      status: isPaid ? ("COMPLETED" as const) : ("PENDING" as const),
      paymentStatus: isPaid ? ("PAID" as const) : ("UNPAID" as const),
      startDate: new Date(Date.now() + ((i % 30) + 1) * 86_400_000),
      timeSlot: "10:00 AM",
      totalPrice: 1000,
      platformFee: 100,
      providerEarnings: 900,
      createdAt: new Date(Date.now() - (i % 30) * 86_400_000),
    });
  }
  await prisma.booking.createMany({ data: bookingRows, skipDuplicates: true });

  // 3,000 payments
  const paymentRows = [];
  for (let i = 0; i < 3000; i++) {
    paymentRows.push({
      id: `scale-pay-${i}`,
      bookingId: `scale-bk-${i}`,
      userId: `scale-user-${500 + (i % 1500)}`,
      gateway: "sandbox",
      amount: 1000,
      currency: "INR",
      status: "PAID" as const,
      method: i % 5 === 0 ? "BANK_TRANSFER" : "STRIPE",
      createdAt: new Date(Date.now() - (i % 30) * 86_400_000),
    });
  }
  await prisma.payment.createMany({ data: paymentRows, skipDuplicates: true });

  // 4,000 notifications
  const notifRows = [];
  for (let i = 0; i < 4000; i++) {
    notifRows.push({
      id: `scale-notif-${i}`,
      userId: `scale-user-${i % 2000}`,
      title: `Scale Notification ${i}`,
      body: `Synthetic notification message ${i}`,
      isRead: i % 2 === 0,
      createdAt: new Date(Date.now() - (i % 30) * 86_400_000),
    });
  }
  await prisma.notification.createMany({ data: notifRows, skipDuplicates: true });

  // 2,000 audit logs
  const auditRows = [];
  for (let i = 0; i < 2000; i++) {
    auditRows.push({
      id: `scale-audit-${i}`,
      adminId: admin.id,
      action: "SCALE_AUDIT",
      entityType: i % 2 === 0 ? "Booking" : "User",
      entityId: `scale-${i}`,
      createdAt: new Date(Date.now() - (i % 30) * 86_400_000),
    });
  }
  await prisma.auditLog.createMany({ data: auditRows, skipDuplicates: true });
}

async function runExplainQueries() {
  const plans: Record<string, string[]> = {};
  const queries: Record<string, string> = {
    users_role_createdAt: `EXPLAIN ANALYZE SELECT id, name, email FROM "User" WHERE role = 'PROVIDER' ORDER BY "createdAt" DESC LIMIT 20`,
    bookings_daily_agg: `EXPLAIN ANALYZE SELECT DATE_TRUNC('day', "createdAt"), COUNT(*), SUM("totalPrice") FROM "Booking" WHERE "createdAt" >= NOW() - INTERVAL '30 days' GROUP BY 1`,
    payments_method_createdAt: `EXPLAIN ANALYZE SELECT id, amount FROM "Payment" WHERE method = 'BANK_TRANSFER' ORDER BY "createdAt" DESC LIMIT 20`,
    audit_entity_createdAt: `EXPLAIN ANALYZE SELECT id, action FROM "AuditLog" WHERE "entityType" = 'Booking' ORDER BY "createdAt" DESC LIMIT 20`,
  };
  for (const [k, sql] of Object.entries(queries)) {
    const rows = await prisma.$queryRawUnsafe<{ "QUERY PLAN": string }[]>(sql);
    plans[k] = rows.map((r) => r["QUERY PLAN"]);
  }
  return plans;
}

async function benchmarkEndpoint(cookie: string, label: string, url: string, runs = 20) {
  const times: number[] = [];
  let payloadBytes = 0;
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    const res = await fetch(`${BASE}${url}`, { headers: { Cookie: cookie } });
    const text = await res.text();
    const dt = performance.now() - t0;
    if (res.status !== 200) throw new Error(`${label} returned ${res.status}`);
    times.push(dt);
    payloadBytes = Buffer.byteLength(text, "utf8");
  }
  const sorted = [...times].sort((a, b) => a - b);
  return {
    endpoint: label,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
    payloadKb: Number((payloadBytes / 1024).toFixed(2)),
  };
}

async function main() {
  console.log("Seeding large synthetic dataset into disposable DB...");
  await seedScaleDataset();
  console.log("Seeded: 2000 users, 500 staff, 2000 services, 4000 bookings, 3000 payments, 4000 notifications, 2000 audit logs.");

  const plans = await runExplainQueries();
  console.log("\n=== EXPLAIN ANALYZE PLANS ===");
  for (const [k, lines] of Object.entries(plans)) {
    console.log(`\n-- ${k} --`);
    for (const l of lines.slice(0, 4)) console.log(l);
  }

  const loginRes = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "qa-admin@crescent.local", password: QA_PASS }),
  });
  if (loginRes.status !== 200) throw new Error("Admin login failed");
  const cookie = loginRes.headers.get("set-cookie")?.split(";")[0] || "";

  // Warmup
  await fetch(`${BASE}/api/admin/overview?range=30d`, { headers: { Cookie: cookie } });

  const results = [];
  results.push(await benchmarkEndpoint(cookie, "GET /api/admin/overview?range=30d", "/api/admin/overview?range=30d"));
  results.push(await benchmarkEndpoint(cookie, "GET /api/admin/users?page=1&pageSize=20", "/api/admin/users?page=1&pageSize=20"));
  results.push(await benchmarkEndpoint(cookie, "GET /api/admin/bookings?page=1&pageSize=20", "/api/admin/bookings?page=1&pageSize=20"));
  results.push(await benchmarkEndpoint(cookie, "GET /api/admin/finance?view=transactions&page=1&pageSize=20", "/api/admin/finance?view=transactions&page=1&pageSize=20"));
  results.push(await benchmarkEndpoint(cookie, "GET /api/admin/audit-logs?page=1&pageSize=20", "/api/admin/audit-logs?page=1&pageSize=20"));
  results.push(await benchmarkEndpoint(cookie, "GET /api/admin/reports?type=refunds&page=1&pageSize=20", "/api/admin/reports?type=refunds&page=1&pageSize=20"));

  console.log("\n=== API BENCHMARK RESULTS (20 runs each) ===");
  console.table(results);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
