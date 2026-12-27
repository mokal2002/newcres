import "reflect-metadata";
import cookieParser from "cookie-parser";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { AuthModule } from "../src/auth/auth.module";
import { PRISMA_CLIENT } from "../src/auth/auth.service";

const TEST_DB_URL = process.env.AUTH_TEST_DATABASE_URL;
const describeIfDb = TEST_DB_URL ? describe : describe.skip;
const ORIGIN = "http://localhost:3000";

function extractCookie(res: request.Response): string {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const found = list.find((c) => c.startsWith("crescent_session="));
  return found ? found.split(";")[0] : "";
}

describeIfDb("Phase 3I.1 AdminOversightModule — Real PostgreSQL (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;

  let customerCookie = "";
  let providerCookie = "";
  let staffCookie = "";
  let adminCookie = "";
  let superAdminCookie = "";

  let customerId = "";
  let providerId = "";
  let adminId = "";
  let categoryId = "";
  let serviceId = "";
  let bookingId = "";
  let abuseReportId = "";

  async function cleanRows() {
    const users = await prisma.user.findMany({
      where: { email: { startsWith: "p3i1o-" } },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);
    if (userIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { adminId: { in: userIds } } });
      await prisma.abuseReport.deleteMany({ where: { reporterId: { in: userIds } } });
      await prisma.commission.deleteMany({ where: { providerId: { in: userIds } } });
      await prisma.booking.deleteMany({
        where: { OR: [{ customerId: { in: userIds } }, { providerId: { in: userIds } }] },
      });
      await prisma.service.deleteMany({ where: { providerId: { in: userIds } } });
      await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await prisma.category.deleteMany({ where: { slug: "p3i1o-cat" } });
  }

  async function createUser(
    email: string,
    role: "CUSTOMER" | "PROVIDER" | "STAFF" | "ADMIN" | "SUPER_ADMIN",
    name: string
  ) {
    const reg = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", ORIGIN)
      .send({
        firstName: "P3I1O",
        lastName: name,
        email,
        password: "Password123!",
        role: role === "PROVIDER" ? "PROVIDER" : "CUSTOMER",
        businessName: role === "PROVIDER" ? `Biz ${name}` : undefined,
      });
    expect(reg.status).toBe(201);
    const id = reg.body.user.id as string;
    if (role !== "CUSTOMER" && role !== "PROVIDER") {
      await prisma.user.update({ where: { id }, data: { role } });
      const login = await request(app.getHttpServer())
        .post("/api/v1/auth/login")
        .set("Origin", ORIGIN)
        .send({ email, password: "Password123!" });
      expect(login.status).toBe(200);
      return { id, cookie: extractCookie(login) };
    }
    return { id, cookie: extractCookie(reg) };
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB_URL;
    process.env.AUTH_SECRET =
      process.env.AUTH_SECRET || "test-crescent-auth-secret-at-least-32-chars!!";
    process.env.TRUST_PROXY_HEADERS = "true";

    prisma = new PrismaClient({ datasources: { db: { url: TEST_DB_URL } } });
    await prisma.$connect();
    await cleanRows();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, AuthModule],
    })
      .overrideProvider(PRISMA_CLIENT)
      .useValue(prisma)
      .compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    app.use(cookieParser());
    app.setGlobalPrefix("api/v1");
    await app.init();

    const c = await createUser("p3i1o-cust@crescent.test", "CUSTOMER", "Cust");
    customerId = c.id;
    customerCookie = c.cookie;

    const p = await createUser("p3i1o-prov@crescent.test", "PROVIDER", "Prov");
    providerId = p.id;
    providerCookie = p.cookie;

    const s = await createUser("p3i1o-staff@crescent.test", "STAFF", "Staff");
    staffCookie = s.cookie;

    const a = await createUser("p3i1o-admin@crescent.test", "ADMIN", "Admin");
    adminId = a.id;
    adminCookie = a.cookie;

    const sa = await createUser("p3i1o-super@crescent.test", "SUPER_ADMIN", "Super");
    superAdminCookie = sa.cookie;

    const cat = await prisma.category.create({
      data: { name: "P3I1O Cat", slug: "p3i1o-cat" },
    });
    categoryId = cat.id;

    const svc = await prisma.service.create({
      data: {
        providerId,
        categoryId,
        title: 'Clean, "Special" Service',
        slug: `p3i1o-svc-${Date.now()}`,
        description: "Test service for Phase 3I.1 oversight",
        price: 500,
        durationMinutes: 60,
        status: "PUBLISHED",
      },
    });
    serviceId = svc.id;

    const now = Date.now();
    const bk = await prisma.booking.create({
      data: {
        bookingNumber: `P3I1O-B-${now}`,
        customerId,
        providerId,
        serviceId,
        startDate: new Date(now + 86_400_000),
        endDate: new Date(now + 90_000_000),
        totalPrice: 500,
        platformFee: 50,
        providerEarnings: 450,
        currency: "INR",
        status: "PAID",
        paymentStatus: "PAID",
      },
    });
    bookingId = bk.id;

    await prisma.commission.create({
      data: {
        bookingId,
        providerId,
        currency: "INR",
        grossAmount: 500,
        rate: 10,
        feeAmount: 50,
        netAmount: 450,
        status: "UNPAID",
      },
    });

    const report = await prisma.abuseReport.create({
      data: {
        reporterId: customerId,
        targetType: "SERVICE",
        targetId: serviceId,
        reason: "Misleading price in listing",
        status: "OPEN",
      },
    });
    abuseReportId = report.id;
  });

  afterAll(async () => {
    await cleanRows();
    await prisma.$disconnect();
    await app.close();
  });

  it("enforces ADMIN/SUPER_ADMIN RBAC, OriginGuard, and DB-authoritative role checks", async () => {
    const paths = [
      "/api/v1/admin/overview",
      "/api/v1/admin/audit-logs",
      "/api/v1/admin/reports",
      `/api/v1/admin/providers/${providerId}`,
      "/api/v1/admin/abuse-reports",
    ];

    for (const p of paths) {
      expect((await request(app.getHttpServer()).get(p)).status).toBe(401);
      expect((await request(app.getHttpServer()).get(p).set("Cookie", customerCookie)).status).toBe(403);
      expect((await request(app.getHttpServer()).get(p).set("Cookie", providerCookie)).status).toBe(403);
      expect((await request(app.getHttpServer()).get(p).set("Cookie", staffCookie)).status).toBe(403);
      expect((await request(app.getHttpServer()).get(p).set("Cookie", adminCookie)).status).toBe(200);
      expect((await request(app.getHttpServer()).get(p).set("Cookie", superAdminCookie)).status).toBe(200);
    }

    // Missing Origin rejected on mutation
    const noOrigin = await request(app.getHttpServer())
      .patch("/api/v1/admin/abuse-reports")
      .set("Cookie", adminCookie)
      .send({ id: abuseReportId, status: "UNDER_REVIEW" });
    expect(noOrigin.status).toBe(403);

    // Stale JWT role claim cannot override PostgreSQL role downgrade
    const downgraded = await createUser("p3i1o-downgrade@crescent.test", "ADMIN", "Down");
    await prisma.user.update({ where: { id: downgraded.id }, data: { role: "CUSTOMER" } });
    const staleRes = await request(app.getHttpServer())
      .get("/api/v1/admin/overview")
      .set("Cookie", downgraded.cookie);
    expect(staleRes.status).toBe(403);
  });

  it("preserves overview, provider detail, reports + CSV export, abuse reports, and read-only audit logs", async () => {
    const ov = await request(app.getHttpServer())
      .get("/api/v1/admin/overview?range=30d")
      .set("Cookie", adminCookie);
    expect(ov.status).toBe(200);
    expect(ov.body.metrics).toBeDefined();
    expect(Array.isArray(ov.body.activitySeries)).toBe(true);
    expect(ov.body.users[0]?.passwordHash).toBeUndefined();

    const provOk = await request(app.getHttpServer())
      .get(`/api/v1/admin/providers/${providerId}`)
      .set("Cookie", adminCookie);
    expect(provOk.status).toBe(200);
    expect(provOk.body.provider.id).toBe(providerId);
    expect(provOk.body.provider.passwordHash).toBeUndefined();
    expect(provOk.body.financialSummary.grossAmount).toBeGreaterThanOrEqual(500);

    const provMissing = await request(app.getHttpServer())
      .get("/api/v1/admin/providers/non-existent-provider")
      .set("Cookie", adminCookie);
    expect(provMissing.status).toBe(404);

    // Reports JSON + CSV
    const repJson = await request(app.getHttpServer())
      .get("/api/v1/admin/reports?type=admin-earnings&page=1&pageSize=10")
      .set("Cookie", adminCookie);
    expect(repJson.status).toBe(200);
    expect(Array.isArray(repJson.body.rows)).toBe(true);

    const repCsv = await request(app.getHttpServer())
      .get("/api/v1/admin/reports?type=admin-earnings&export=csv")
      .set("Cookie", adminCookie);
    expect(repCsv.status).toBe(200);
    expect(repCsv.headers["content-type"]).toContain("text/csv; charset=utf-8");
    expect(repCsv.headers["content-disposition"]).toContain(
      'attachment; filename="crescent-admin-earnings.csv"'
    );
    expect(repCsv.text).toContain("Booking #,Service,Provider,Currency");
    expect(repCsv.text).toContain('"Clean, ""Special"" Service"');

    // Abuse report PATCH + AuditLog
    const patchAbuse = await request(app.getHttpServer())
      .patch("/api/v1/admin/abuse-reports")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ id: abuseReportId, status: "RESOLVED", adminNotes: "Verified and resolved" });
    expect(patchAbuse.status).toBe(200);
    expect(patchAbuse.body.report.status).toBe("RESOLVED");
    expect(patchAbuse.body.report.resolvedBy).toBe(adminId);

    const logsRes = await request(app.getHttpServer())
      .get("/api/v1/admin/audit-logs?entityType=AbuseReport&page=1&pageSize=10")
      .set("Cookie", adminCookie);
    expect(logsRes.status).toBe(200);
    expect(
      logsRes.body.logs.some(
        (l: { entityId: string; action: string }) =>
          l.entityId === abuseReportId && l.action === "ABUSE_REPORT_RESOLVED"
      )
    ).toBe(true);

    // Audit logs remain strictly read-only
    const patchAudit = await request(app.getHttpServer())
      .patch("/api/v1/admin/audit-logs")
      .set("Origin", ORIGIN)
      .set("Cookie", superAdminCookie)
      .send({});
    expect(patchAudit.status).toBe(404);
  });
});
