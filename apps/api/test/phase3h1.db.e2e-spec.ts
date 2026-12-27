import "reflect-metadata";
import cookieParser from "cookie-parser";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { AuthModule } from "../src/auth/auth.module";
import { PRISMA_CLIENT } from "../src/auth/auth.service";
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

describeIfDb("Phase 3H.1 Payouts & Refunds — Real PostgreSQL (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let mailService: MailService;

  let provider1Cookie = "";
  let provider2Cookie = "";
  let customerCookie = "";
  let adminCookie = "";

  let provider1Id = "";
  let provider2Id = "";
  let customerId = "";
  let categoryId = "";
  let serviceId = "";
  let paidBooking1Id = "";
  let paidBooking2Id = "";
  let paidBookingConcId = "";
  let unpaidBookingId = "";

  async function cleanPhase3h1Rows() {
    const users = await prisma.user.findMany({
      where: { email: { startsWith: "p3h1-" } },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);

    if (userIds.length > 0) {
      await prisma.notificationOutbox.deleteMany({
        where: { recipientId: { in: userIds } },
      });
      await prisma.notification.deleteMany({
        where: { userId: { in: userIds } },
      });
      await prisma.refundRequest.deleteMany({
        where: { userId: { in: userIds } },
      });
      await prisma.commission.deleteMany({
        where: { providerId: { in: userIds } },
      });
      await prisma.payout.deleteMany({
        where: { providerId: { in: userIds } },
      });
      await prisma.booking.deleteMany({
        where: {
          OR: [
            { customerId: { in: userIds } },
            { providerId: { in: userIds } },
          ],
        },
      });
      await prisma.service.deleteMany({
        where: { providerId: { in: userIds } },
      });
      await prisma.session.deleteMany({
        where: { userId: { in: userIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: userIds } },
      });
    }

    await prisma.category.deleteMany({
      where: { slug: "p3h1-category" },
    });
  }

  async function registerAndLogin(
    email: string,
    role: "CUSTOMER" | "PROVIDER" | "ADMIN",
    name: string
  ): Promise<{ id: string; cookie: string }> {
    const reg = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", ORIGIN)
      .send({
        firstName: "P3H1",
        lastName: name,
        email,
        password: "Password123!",
        role: role === "ADMIN" ? "CUSTOMER" : role,
        businessName: role === "PROVIDER" ? `Biz ${name}` : undefined,
      });
    expect(reg.status).toBe(201);
    const id = reg.body.user.id as string;

    if (role === "ADMIN") {
      await prisma.user.update({
        where: { id },
        data: { role: "ADMIN" },
      });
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

    prisma = new PrismaClient({
      datasources: { db: { url: TEST_DB_URL } },
    });
    await prisma.$connect();
    await cleanPhase3h1Rows();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, AuthModule],
    })
      .overrideProvider(PRISMA_CLIENT)
      .useValue(prisma)
      .compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix("api/v1");
    await app.init();

    mailService = moduleRef.get(MailService);

    const p1 = await registerAndLogin(
      "p3h1-provider1@crescent.test",
      "PROVIDER",
      "P3H1 Provider One"
    );
    provider1Id = p1.id;
    provider1Cookie = p1.cookie;

    const p2 = await registerAndLogin(
      "p3h1-provider2@crescent.test",
      "PROVIDER",
      "P3H1 Provider Two"
    );
    provider2Id = p2.id;
    provider2Cookie = p2.cookie;

    const cust = await registerAndLogin(
      "p3h1-customer@crescent.test",
      "CUSTOMER",
      "P3H1 Customer"
    );
    customerId = cust.id;
    customerCookie = cust.cookie;

    const adm = await registerAndLogin(
      "p3h1-admin@crescent.test",
      "ADMIN",
      "P3H1 Admin"
    );
    adminCookie = adm.cookie;

    const category = await prisma.category.create({
      data: {
        name: "P3H1 Category",
        slug: "p3h1-category",
      },
    });
    categoryId = category.id;

    const service = await prisma.service.create({
      data: {
        providerId: provider1Id,
        categoryId,
        title: "P3H1 Test Service",
        slug: `p3h1-service-${Date.now()}`,
        description: "Phase 3H.1 test service",
        price: 1000,
        durationMinutes: 60,
        status: "PUBLISHED",
      },
    });
    serviceId = service.id;

    const now = Date.now();
    const b1 = await prisma.booking.create({
      data: {
        bookingNumber: `P3H1-B1-${now}`,
        customerId,
        providerId: provider1Id,
        serviceId,
        startDate: new Date(now + 86_400_000),
        endDate: new Date(now + 90_000_000),
        totalPrice: 1000,
        status: "CONFIRMED",
        paymentStatus: "PAID",
      },
    });
    paidBooking1Id = b1.id;

    const b2 = await prisma.booking.create({
      data: {
        bookingNumber: `P3H1-B2-${now}`,
        customerId,
        providerId: provider2Id,
        serviceId,
        startDate: new Date(now + 172_800_000),
        endDate: new Date(now + 176_400_000),
        totalPrice: 500,
        status: "CONFIRMED",
        paymentStatus: "PAID",
      },
    });
    paidBooking2Id = b2.id;

    const bConc = await prisma.booking.create({
      data: {
        bookingNumber: `P3H1-BC-${now}`,
        customerId,
        providerId: provider1Id,
        serviceId,
        startDate: new Date(now + 259_200_000),
        endDate: new Date(now + 262_800_000),
        totalPrice: 750,
        status: "CONFIRMED",
        paymentStatus: "PAID",
      },
    });
    paidBookingConcId = bConc.id;

    const bUnpaid = await prisma.booking.create({
      data: {
        bookingNumber: `P3H1-BU-${now}`,
        customerId,
        providerId: provider1Id,
        serviceId,
        startDate: new Date(now + 345_600_000),
        endDate: new Date(now + 349_200_000),
        totalPrice: 400,
        status: "PENDING",
        paymentStatus: "UNPAID",
      },
    });
    unpaidBookingId = bUnpaid.id;

    await prisma.commission.createMany({
      data: [
        {
          bookingId: paidBooking1Id,
          providerId: provider1Id,
          grossAmount: 1000,
          rate: 0.1,
          feeAmount: 100,
          netAmount: 900,
          status: "UNPAID",
        },
        {
          bookingId: paidBooking2Id,
          providerId: provider2Id,
          grossAmount: 500,
          rate: 0.1,
          feeAmount: 50,
          netAmount: 450,
          status: "UNPAID",
        },
      ],
    });
  });

  afterAll(async () => {
    await cleanPhase3h1Rows();
    await prisma.$disconnect();
    await app.close();
  });

  it("enforces authentication, OriginGuard, and RolesGuard on payouts and refunds", async () => {
    const unauthGet = await request(app.getHttpServer()).get("/api/v1/payouts");
    expect(unauthGet.status).toBe(401);

    const noOriginPayout = await request(app.getHttpServer())
      .post("/api/v1/payouts")
      .set("Cookie", provider1Cookie)
      .send({ method: "BANK_TRANSFER" });
    expect(noOriginPayout.status).toBe(403);

    const noOriginRefund = await request(app.getHttpServer())
      .post("/api/v1/refunds/request")
      .set("Cookie", customerCookie)
      .send({ bookingId: paidBooking1Id, reason: "Service issue" });
    expect(noOriginRefund.status).toBe(403);

    const custPayout = await request(app.getHttpServer())
      .post("/api/v1/payouts")
      .set("Origin", ORIGIN)
      .set("Cookie", customerCookie)
      .send({ method: "BANK_TRANSFER" });
    expect(custPayout.status).toBe(403);

    const provPatch = await request(app.getHttpServer())
      .patch("/api/v1/payouts")
      .set("Origin", ORIGIN)
      .set("Cookie", provider1Cookie)
      .send({ payoutId: "non-existent", status: "PAID" });
    expect(provPatch.status).toBe(403);
  });

  it("scopes GET /api/v1/payouts to provider unless admin requests scope=all", async () => {
    const provRes = await request(app.getHttpServer())
      .get("/api/v1/payouts?scope=all")
      .set("Cookie", provider1Cookie);
    expect(provRes.status).toBe(200);
    expect(provRes.body.commissions).toHaveLength(1);
    expect(provRes.body.commissions[0].providerId).toBe(provider1Id);
    expect(provRes.body.summary.availableBalance).toBe(900);

    const adminRes = await request(app.getHttpServer())
      .get("/api/v1/payouts?scope=all")
      .set("Cookie", adminCookie);
    expect(adminRes.status).toBe(200);
    expect(adminRes.body.commissions.length).toBeGreaterThanOrEqual(2);
  });

  it("handles concurrent POST /api/v1/payouts safely via advisory lock", async () => {
    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/payouts")
        .set("Origin", ORIGIN)
        .set("Cookie", provider1Cookie)
        .send({ method: "BANK_TRANSFER", accountDetails: { bank: "HDFC" } }),
      request(app.getHttpServer())
        .post("/api/v1/payouts")
        .set("Origin", ORIGIN)
        .set("Cookie", provider1Cookie)
        .send({ method: "BANK_TRANSFER", accountDetails: { bank: "HDFC" } }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 400]);

    const createdPayout = resA.status === 201 ? resA.body.payout : resB.body.payout;
    expect(Number(createdPayout.amount)).toBe(900);
    expect(createdPayout.status).toBe("PENDING");

    const walletAfter = await request(app.getHttpServer())
      .get("/api/v1/payouts")
      .set("Cookie", provider1Cookie);
    expect(walletAfter.body.summary.availableBalance).toBe(0);
  });

  it("processes REJECTED and PAID payouts atomically with outbox and post-commit email", async () => {
    const listBefore = await request(app.getHttpServer())
      .get("/api/v1/payouts")
      .set("Cookie", provider1Cookie);
    const pendingPayoutId = listBefore.body.payouts[0].id as string;

    const rejectRes = await request(app.getHttpServer())
      .patch("/api/v1/payouts")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ payoutId: pendingPayoutId, status: "REJECTED" });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.payout.status).toBe("REJECTED");

    const repeatReject = await request(app.getHttpServer())
      .patch("/api/v1/payouts")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ payoutId: pendingPayoutId, status: "PAID" });
    expect(repeatReject.status).toBe(409);

    const outboxRejected = await prisma.notificationOutbox.findUnique({
      where: { idempotencyKey: `payout:${pendingPayoutId}:REJECTED` },
    });
    expect(outboxRejected?.eventType).toBe("PAYOUT_REJECTED");

    const reRequest = await request(app.getHttpServer())
      .post("/api/v1/payouts")
      .set("Origin", ORIGIN)
      .set("Cookie", provider1Cookie)
      .send({ method: "PAYPAL", accountDetails: { email: "p1@paypal.test" } });
    expect(reRequest.status).toBe(201);
    const payout2Id = reRequest.body.payout.id as string;

    const emailSpy = jest
      .spyOn(mailService, "sendEmail")
      .mockResolvedValue({ delivered: false, mode: "sandbox" });

    const paidRes = await request(app.getHttpServer())
      .patch("/api/v1/payouts")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ payoutId: payout2Id, status: "PAID", reference: "UTR-3H1-001" });
    expect(paidRes.status).toBe(200);
    expect(paidRes.body.payout.status).toBe("PAID");
    expect(paidRes.body.payout.reference).toBe("UTR-3H1-001");

    expect(emailSpy).toHaveBeenCalledTimes(1);
    expect(emailSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "p3h1-provider1@crescent.test",
        subject: "Payout Processed — Crescent",
      })
    );
    emailSpy.mockRestore();

    const outboxPaid = await prisma.notificationOutbox.findUnique({
      where: { idempotencyKey: `payout:${payout2Id}:PAID` },
    });
    expect(outboxPaid?.eventType).toBe("PAYOUT_PAID");

    const walletAfterPaid = await request(app.getHttpServer())
      .get("/api/v1/payouts")
      .set("Cookie", provider1Cookie);
    expect(walletAfterPaid.body.summary.totalPaidOut).toBe(900);
    expect(walletAfterPaid.body.summary.availableBalance).toBe(0);
  });

  it("validates refund requests and blocks concurrent duplicate pending refunds", async () => {
    const shortReason = await request(app.getHttpServer())
      .post("/api/v1/refunds/request")
      .set("Origin", ORIGIN)
      .set("Cookie", customerCookie)
      .send({ bookingId: paidBooking1Id, reason: "bad" });
    expect(shortReason.status).toBe(400);

    const otherOwner = await request(app.getHttpServer())
      .post("/api/v1/refunds/request")
      .set("Origin", ORIGIN)
      .set("Cookie", provider2Cookie)
      .send({ bookingId: paidBooking1Id, reason: "Not my booking" });
    expect(otherOwner.status).toBe(404);

    const unpaidRes = await request(app.getHttpServer())
      .post("/api/v1/refunds/request")
      .set("Origin", ORIGIN)
      .set("Cookie", customerCookie)
      .send({ bookingId: unpaidBookingId, reason: "Unpaid booking test" });
    expect(unpaidRes.status).toBe(400);

    const created = await request(app.getHttpServer())
      .post("/api/v1/refunds/request")
      .set("Origin", ORIGIN)
      .set("Cookie", customerCookie)
      .send({
        bookingId: paidBooking1Id,
        reason: "Provider could not complete service",
      });
    expect(created.status).toBe(201);
    expect(created.body.refund.status).toBe("PENDING");
    expect(Number(created.body.refund.amount)).toBe(1000);

    const duplicate = await request(app.getHttpServer())
      .post("/api/v1/refunds/request")
      .set("Origin", ORIGIN)
      .set("Cookie", customerCookie)
      .send({
        bookingId: paidBooking1Id,
        reason: "Duplicate refund attempt",
      });
    expect(duplicate.status).toBe(409);

    const [concA, concB] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/refunds/request")
        .set("Origin", ORIGIN)
        .set("Cookie", customerCookie)
        .send({
          bookingId: paidBookingConcId,
          reason: "Concurrent refund attempt A",
        }),
      request(app.getHttpServer())
        .post("/api/v1/refunds/request")
        .set("Origin", ORIGIN)
        .set("Cookie", customerCookie)
        .send({
          bookingId: paidBookingConcId,
          reason: "Concurrent refund attempt B",
        }),
    ]);

    const concStatuses = [concA.status, concB.status].sort((a, b) => a - b);
    expect(concStatuses).toEqual([201, 409]);

    const concCount = await prisma.refundRequest.count({
      where: { bookingId: paidBookingConcId },
    });
    expect(concCount).toBe(1);
  });
});
