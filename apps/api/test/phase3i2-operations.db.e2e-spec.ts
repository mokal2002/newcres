import "reflect-metadata";
import cookieParser from "cookie-parser";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { AuthModule } from "../src/auth/auth.module";
import { PRISMA_CLIENT } from "../src/auth/auth.service";
import { getProviderEntitlementSummary } from "../src/common/entitlements";
import { processOutboxBatch } from "../src/common/outbox";
import { MailService } from "../src/mail/mail.service";

const TEST_DB_URL = process.env.AUTH_TEST_DATABASE_URL;
const describeIfDb = TEST_DB_URL ? describe : describe.skip;
const ORIGIN = "http://localhost:3000";

function extractCookie(res: request.Response): string {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const found = list.find((c) => c.startsWith("crescent_session="));
  return found ? found.split(";")[0] : "";
}

describeIfDb("Phase 3I.2 AdminOperationsModule — Real PostgreSQL (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let mailService: MailService;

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
  let unpaidBookingId = "";
  let paidBookingId = "";
  let verificationId = "";

  async function cleanRows() {
    const users = await prisma.user.findMany({
      where: { email: { startsWith: "p3i2-" } },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);
    if (userIds.length > 0) {
      await prisma.notificationOutbox.deleteMany({ where: { recipientId: { in: userIds } } });
      await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.auditLog.deleteMany({ where: { adminId: { in: userIds } } });
      await prisma.announcement.deleteMany({ where: { createdBy: { in: userIds } } });
      await prisma.membershipTransaction.deleteMany({ where: { providerId: { in: userIds } } });
      await prisma.providerSubscription.deleteMany({ where: { providerId: { in: userIds } } });
      await prisma.verificationRequest.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.booking.deleteMany({
        where: { OR: [{ customerId: { in: userIds } }, { providerId: { in: userIds } }] },
      });
      await prisma.service.deleteMany({ where: { providerId: { in: userIds } } });
      await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await prisma.category.deleteMany({ where: { slug: "p3i2-cat" } });
    await prisma.membershipPlan.deleteMany({ where: { slug: { startsWith: "p3i2-" } } });
    await prisma.coupon.deleteMany({ where: { code: { startsWith: "P3I2" } } });
    await prisma.emailTemplate.deleteMany({ where: { key: "p3i2_tpl" } });
    await prisma.smsTemplate.deleteMany({ where: { key: "p3i2_sms" } });
    await prisma.contactMessage.deleteMany({ where: { email: "p3i2-visitor@crescent.test" } });
    await prisma.notificationOutbox.deleteMany({
      where: { idempotencyKey: { startsWith: "p3i2:" } },
    });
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
        firstName: "P3I2",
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

    mailService = moduleRef.get(MailService);

    const c = await createUser("p3i2-cust@crescent.test", "CUSTOMER", "Cust");
    customerId = c.id;
    customerCookie = c.cookie;

    const p = await createUser("p3i2-prov@crescent.test", "PROVIDER", "Prov");
    providerId = p.id;
    providerCookie = p.cookie;

    const s = await createUser("p3i2-staff@crescent.test", "STAFF", "Staff");
    staffCookie = s.cookie;

    const a = await createUser("p3i2-admin@crescent.test", "ADMIN", "Admin");
    adminId = a.id;
    adminCookie = a.cookie;

    const sa = await createUser("p3i2-super@crescent.test", "SUPER_ADMIN", "Super");
    superAdminCookie = sa.cookie;

    const cat = await prisma.category.create({
      data: { name: "P3I2 Cat", slug: "p3i2-cat" },
    });
    categoryId = cat.id;

    const svc = await prisma.service.create({
      data: {
        providerId,
        categoryId,
        title: "P3I2 Existing Service",
        slug: `p3i2-svc-${Date.now()}`,
        description: "Test service for Phase 3I.2 operations",
        price: 800,
        durationMinutes: 60,
        status: "PUBLISHED",
      },
    });
    serviceId = svc.id;

    const now = Date.now();
    const bUnpaid = await prisma.booking.create({
      data: {
        bookingNumber: `P3I2-U-${now}`,
        customerId,
        providerId,
        serviceId,
        startDate: new Date(now + 86_400_000),
        endDate: new Date(now + 90_000_000),
        totalPrice: 800,
        status: "PENDING",
        paymentStatus: "UNPAID",
      },
    });
    unpaidBookingId = bUnpaid.id;

    const bPaid = await prisma.booking.create({
      data: {
        bookingNumber: `P3I2-P-${now}`,
        customerId,
        providerId,
        serviceId,
        startDate: new Date(now + 172_800_000),
        endDate: new Date(now + 176_400_000),
        totalPrice: 800,
        status: "PAID",
        paymentStatus: "PAID",
      },
    });
    paidBookingId = bPaid.id;

    const ver = await prisma.verificationRequest.create({
      data: {
        userId: providerId,
        documentType: "GST_CERTIFICATE",
        documentUrl: "/api/uploads/verification/p3i2-doc.pdf",
        status: "PENDING",
      },
    });
    verificationId = ver.id;
  });

  afterAll(async () => {
    await cleanRows();
    await prisma.$disconnect();
    await app.close();
  });

  it("enforces ADMIN/SUPER_ADMIN RBAC, OriginGuard, and DB-authoritative role checks across all 8 routes", async () => {
    const getRoutes = [
      "/api/v1/admin/services",
      `/api/v1/admin/services/${serviceId}`,
      "/api/v1/admin/bookings",
      "/api/v1/admin/verifications",
      "/api/v1/admin/memberships?kind=plans",
      "/api/v1/admin/marketing?kind=coupons",
      "/api/v1/admin/communication?kind=messages",
      "/api/v1/admin/outbox",
    ];

    for (const r of getRoutes) {
      expect((await request(app.getHttpServer()).get(r)).status).toBe(401);
      expect((await request(app.getHttpServer()).get(r).set("Cookie", customerCookie)).status).toBe(403);
      expect((await request(app.getHttpServer()).get(r).set("Cookie", providerCookie)).status).toBe(403);
      expect((await request(app.getHttpServer()).get(r).set("Cookie", staffCookie)).status).toBe(403);
      expect((await request(app.getHttpServer()).get(r).set("Cookie", adminCookie)).status).toBe(200);
      expect((await request(app.getHttpServer()).get(r).set("Cookie", superAdminCookie)).status).toBe(200);
    }

    const noOrigin = await request(app.getHttpServer())
      .post("/api/v1/admin/services")
      .set("Cookie", adminCookie)
      .send({});
    expect(noOrigin.status).toBe(403);

    const downgraded = await createUser("p3i2-down@crescent.test", "ADMIN", "Down");
    await prisma.user.update({ where: { id: downgraded.id }, data: { role: "CUSTOMER" } });
    expect(
      (await request(app.getHttpServer()).get("/api/v1/admin/services").set("Cookie", downgraded.cookie)).status
    ).toBe(403);
  });

  it("handles admin services CRUD, booking CSV & transitions, and provider verifications with AuditLogs", async () => {
    // Services create, update, archive (when bookings exist), and delete (when unused)
    const createSvc = await request(app.getHttpServer())
      .post("/api/v1/admin/services")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({
        title: "P3I2 Temp Service",
        description: "Temporary service created by admin",
        price: 500,
        categoryId,
        providerId,
      });
    expect(createSvc.status).toBe(201);
    const tempSvcId = createSvc.body.service.id as string;

    const patchSvc = await request(app.getHttpServer())
      .patch(`/api/v1/admin/services/${tempSvcId}`)
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ featured: true });
    expect(patchSvc.status).toBe(200);
    expect(patchSvc.body.service.featured).toBe(true);

    const delUnused = await request(app.getHttpServer())
      .delete(`/api/v1/admin/services/${tempSvcId}`)
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie);
    expect(delUnused.status).toBe(200);
    expect(delUnused.body.deleted).toBe(true);

    const archiveUsed = await request(app.getHttpServer())
      .delete(`/api/v1/admin/services/${serviceId}`)
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie);
    expect(archiveUsed.status).toBe(200);
    expect(archiveUsed.body.archived).toBe(true);

    // Bookings CSV & transition guards
    const csvRes = await request(app.getHttpServer())
      .get("/api/v1/admin/bookings?export=csv")
      .set("Cookie", adminCookie);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers["content-type"]).toContain("text/csv; charset=utf-8");
    expect(csvRes.headers["content-disposition"]).toContain('filename="crescent-bookings.csv"');

    const unpaidConfirm = await request(app.getHttpServer())
      .patch("/api/v1/admin/bookings")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ bookingId: unpaidBookingId, status: "CONFIRMED" });
    expect(unpaidConfirm.status).toBe(409);

    const paidConfirm = await request(app.getHttpServer())
      .patch("/api/v1/admin/bookings")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ bookingId: paidBookingId, status: "CONFIRMED" });
    expect(paidConfirm.status).toBe(200);
    expect(paidConfirm.body.booking.status).toBe("CONFIRMED");

    // Verifications approval & rejection
    const rejectNoNotes = await request(app.getHttpServer())
      .patch("/api/v1/admin/verifications")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ id: verificationId, status: "REJECTED" });
    expect(rejectNoNotes.status).toBe(400);

    const approveVer = await request(app.getHttpServer())
      .patch("/api/v1/admin/verifications")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ id: verificationId, status: "APPROVED", reviewNotes: "Verified KYC" });
    expect(approveVer.status).toBe(200);
    const provAfterApprove = await prisma.user.findUnique({ where: { id: providerId } });
    expect(provAfterApprove?.isVerifiedProvider).toBe(true);
  });

  it("handles memberships, marketing, communication, and concurrent outbox processing safely", async () => {
    // Memberships plan + assignment + entitlement check
    const planRes = await request(app.getHttpServer())
      .post("/api/v1/admin/memberships")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ kind: "plan", name: "P3I2 Pro Plan", price: 999, durationDays: 30, maxServices: 7 });
    expect(planRes.status).toBe(201);
    const planId = planRes.body.plan.id as string;

    const assignRes = await request(app.getHttpServer())
      .post("/api/v1/admin/memberships")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ kind: "assign", planId, providerId });
    expect(assignRes.status).toBe(201);

    const ent = await getProviderEntitlementSummary(prisma, providerId);
    expect(ent.maxServices).toBe(7);

    // Marketing coupon & announcement
    const couponRes = await request(app.getHttpServer())
      .post("/api/v1/admin/marketing")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ kind: "coupon", code: "P3I2SAVE", discountType: "PERCENT", discountValue: 15 });
    expect(couponRes.status).toBe(201);

    const annRes = await request(app.getHttpServer())
      .post("/api/v1/admin/marketing")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ kind: "announcement", title: "P3I2 Notice", body: "Maintenance window", targetRole: "CUSTOMER" });
    expect(annRes.status).toBe(201);

    // Communication templates + contact reply (mocked email)
    const emailTplRes = await request(app.getHttpServer())
      .post("/api/v1/admin/communication")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ kind: "email-template", key: "p3i2_tpl", name: "P3I2", subject: "Hi", body: "<p>Hi</p>" });
    expect(emailTplRes.status).toBe(201);

    const contact = await prisma.contactMessage.create({
      data: { name: "Visitor", email: "p3i2-visitor@crescent.test", message: "Help needed" },
    });
    const emailSpy = jest
      .spyOn(mailService, "sendEmail")
      .mockRejectedValueOnce(new Error("Simulated SMTP outage"));
    const replyRes = await request(app.getHttpServer())
      .post("/api/v1/admin/communication")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ kind: "reply-contact", id: contact.id, email: contact.email, reply: "We will help!" });
    expect(replyRes.status).toBe(200);
    emailSpy.mockRestore();

    // Outbox: abandoned PROCESSING recovery + concurrent admin & worker batch processing
    const staleDate = new Date(Date.now() - 300_000);
    await prisma.notificationOutbox.createMany({
      data: [
        {
          idempotencyKey: `p3i2:stale:${Date.now()}`,
          eventType: "P3I2_STALE",
          recipientId: customerId,
          title: "Recovered",
          body: "Recovered item",
          status: "PROCESSING",
          lockedAt: staleDate,
          nextRetryAt: new Date(),
        },
        {
          idempotencyKey: `p3i2:pending:${Date.now()}`,
          eventType: "P3I2_PENDING",
          recipientId: customerId,
          title: "Pending",
          body: "Pending item",
          status: "PENDING",
          nextRetryAt: new Date(),
        },
      ],
    });

    const [adminBatch, workerBatch] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/admin/outbox")
        .set("Origin", ORIGIN)
        .set("Cookie", adminCookie)
        .send({ action: "process" }),
      processOutboxBatch(prisma, { batchSize: 25 }),
    ]);
    expect(adminBatch.status).toBe(200);
    const totalSent = (adminBatch.body.result.sent as number) + workerBatch.sent;
    expect(totalSent).toBeGreaterThanOrEqual(2);

    const outboxRows = await prisma.notificationOutbox.findMany({
      where: { idempotencyKey: { startsWith: "p3i2:" } },
    });
    expect(outboxRows.every((r) => r.status === "SENT")).toBe(true);
    for (const r of outboxRows) {
      expect(await prisma.notification.count({ where: { outboxId: r.id } })).toBe(1);
    }

    expect(await prisma.auditLog.count({ where: { adminId } })).toBeGreaterThanOrEqual(8);
  });
});
