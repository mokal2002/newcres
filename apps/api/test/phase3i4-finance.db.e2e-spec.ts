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
import { StripeGateway } from "../src/payments/gateways/stripe.gateway";

const TEST_DB_URL = process.env.AUTH_TEST_DATABASE_URL;
const describeIfDb = TEST_DB_URL ? describe : describe.skip;
const ORIGIN = "http://localhost:3000";

function extractCookie(res: request.Response): string {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const found = list.find((c) => c.startsWith("crescent_session="));
  return found ? found.split(";")[0] : "";
}

describeIfDb("Phase 3I.4 AdminFinanceModule — Real PostgreSQL (e2e)", () => {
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
  let superAdminId = "";
  let categoryId = "";
  let serviceId = "";

  async function cleanRows() {
    const users = await prisma.user.findMany({
      where: { email: { startsWith: "p3i4-" } },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);
    if (userIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { adminId: { in: userIds } } });
      await prisma.notificationOutbox.deleteMany({ where: { recipientId: { in: userIds } } });
      await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.walletLedger.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.refundRequest.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.commission.deleteMany({ where: { providerId: { in: userIds } } });
      await prisma.payout.deleteMany({ where: { providerId: { in: userIds } } });
      await prisma.payment.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.booking.deleteMany({
        where: { OR: [{ customerId: { in: userIds } }, { providerId: { in: userIds } }] },
      });
      await prisma.service.deleteMany({ where: { providerId: { in: userIds } } });
      await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await prisma.category.deleteMany({ where: { slug: "p3i4-cat" } });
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
        firstName: "P3I4",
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

  let bookingSeq = 0;

  async function createBookingWithPayment(opts: {
    price: number;
    method?: string;
    gateway?: string;
    paymentStatus?: "UNPAID" | "PAID" | "REFUNDED";
    txStatus?: "PENDING" | "PAID" | "REFUNDED";
  }) {
    bookingSeq += 1;
    const now = Date.now() + bookingSeq * 1000;
    const booking = await prisma.booking.create({
      data: {
        bookingNumber: `P3I4-${now}-${bookingSeq}`,
        customerId,
        providerId,
        serviceId,
        startDate: new Date(now + 86_400_000),
        endDate: new Date(now + 90_000_000),
        totalPrice: opts.price,
        platformFee: opts.price * 0.1,
        providerEarnings: opts.price * 0.9,
        currency: "INR",
        status: opts.paymentStatus === "PAID" ? "PAID" : "PAY_TO_CONFIRM",
        paymentStatus: opts.paymentStatus ?? "UNPAID",
      },
    });
    const payment = await prisma.payment.create({
      data: {
        bookingId: booking.id,
        userId: customerId,
        gateway: opts.gateway ?? "stripe",
        amount: opts.price,
        currency: "INR",
        status: opts.txStatus ?? "PENDING",
        method: opts.method ?? "STRIPE",
        gatewayOrderId: `cs_p3i4_${now}`,
        gatewayPaymentId: `pi_p3i4_${now}`,
      },
    });
    return { booking, payment };
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB_URL;
    process.env.AUTH_SECRET =
      process.env.AUTH_SECRET || "test-crescent-auth-secret-at-least-32-chars!!";
    process.env.TRUST_PROXY_HEADERS = "true";
    process.env.STRIPE_SECRET_KEY = "sk_test_p3i4_dummy";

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

    const c = await createUser("p3i4-cust@crescent.test", "CUSTOMER", "Cust");
    customerId = c.id;
    customerCookie = c.cookie;

    const p = await createUser("p3i4-prov@crescent.test", "PROVIDER", "Prov");
    providerId = p.id;
    providerCookie = p.cookie;

    const s = await createUser("p3i4-staff@crescent.test", "STAFF", "Staff");
    staffCookie = s.cookie;

    const a = await createUser("p3i4-admin@crescent.test", "ADMIN", "Admin");
    adminId = a.id;
    adminCookie = a.cookie;

    const sa = await createUser("p3i4-super@crescent.test", "SUPER_ADMIN", "Super");
    superAdminId = sa.id;
    superAdminCookie = sa.cookie;

    const cat = await prisma.category.create({
      data: { name: "P3I4 Cat", slug: "p3i4-cat" },
    });
    categoryId = cat.id;

    const svc = await prisma.service.create({
      data: {
        providerId,
        categoryId,
        title: "P3I4 Finance Service",
        slug: `p3i4-svc-${Date.now()}`,
        description: "Test service for Phase 3I.4 finance",
        price: 1000,
        durationMinutes: 60,
        status: "PUBLISHED",
      },
    });
    serviceId = svc.id;
  });

  afterAll(async () => {
    await cleanRows();
    await prisma.$disconnect();
    await app.close();
  });

  it("enforces RBAC (ADMIN vs SUPER_ADMIN wallet adjust) and OriginGuard", async () => {
    for (const path of ["/api/v1/admin/finance?view=transactions", "/api/v1/admin/refunds"]) {
      expect((await request(app.getHttpServer()).get(path)).status).toBe(401);
      expect((await request(app.getHttpServer()).get(path).set("Cookie", customerCookie)).status).toBe(403);
      expect((await request(app.getHttpServer()).get(path).set("Cookie", providerCookie)).status).toBe(403);
      expect((await request(app.getHttpServer()).get(path).set("Cookie", staffCookie)).status).toBe(403);
      expect((await request(app.getHttpServer()).get(path).set("Cookie", adminCookie)).status).toBe(200);
      expect((await request(app.getHttpServer()).get(path).set("Cookie", superAdminCookie)).status).toBe(200);
    }

    // ADMIN blocked from POST /admin/finance (wallet adjust)
    expect(
      (
        await request(app.getHttpServer())
          .post("/api/v1/admin/finance")
          .set("Origin", ORIGIN)
          .set("Cookie", adminCookie)
          .send({ userId: customerId, type: "CREDIT", amount: 100, reason: "Admin attempt" })
      ).status
    ).toBe(403);

    // Missing Origin rejected
    expect(
      (
        await request(app.getHttpServer())
          .post("/api/v1/admin/finance")
          .set("Cookie", superAdminCookie)
          .send({ userId: customerId, type: "CREDIT", amount: 100, reason: "No origin" })
      ).status
    ).toBe(403);
  });

  it("handles all 5 finance GET views, CSV export, concurrent wallet adjustments, manual payment verify, and payout delegation", async () => {
    const { booking: bkVerify, payment: payVerify } = await createBookingWithPayment({
      price: 1000,
      method: "BANK_TRANSFER",
    });

    for (const view of ["transactions", "bank-transfers", "cod", "wallets", "payouts"]) {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/admin/finance?view=${view}`)
        .set("Cookie", adminCookie);
      expect(res.status).toBe(200);
    }
    expect(
      (await request(app.getHttpServer()).get("/api/v1/admin/finance?view=unknown").set("Cookie", adminCookie)).status
    ).toBe(400);

    const csvRes = await request(app.getHttpServer())
      .get("/api/v1/admin/finance?view=transactions&export=csv")
      .set("Cookie", adminCookie);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers["content-type"]).toContain("text/csv; charset=utf-8");
    expect(csvRes.headers["content-disposition"]).toContain('filename="crescent-transactions.csv"');

    // Wallet CREDIT, negative balance 409, and concurrent CREDIT + DEBIT serialization
    const creditRes = await request(app.getHttpServer())
      .post("/api/v1/admin/finance")
      .set("Origin", ORIGIN)
      .set("Cookie", superAdminCookie)
      .send({ userId: customerId, type: "CREDIT", amount: 500, reason: "Initial bonus" });
    expect(creditRes.status).toBe(201);

    const negRes = await request(app.getHttpServer())
      .post("/api/v1/admin/finance")
      .set("Origin", ORIGIN)
      .set("Cookie", superAdminCookie)
      .send({ userId: customerId, type: "DEBIT", amount: 900, reason: "Overdraft attempt" });
    expect(negRes.status).toBe(409);

    const [c1, c2] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/admin/finance")
        .set("Origin", ORIGIN)
        .set("Cookie", superAdminCookie)
        .send({ userId: customerId, type: "CREDIT", amount: 200, reason: "Concurrent +200" }),
      request(app.getHttpServer())
        .post("/api/v1/admin/finance")
        .set("Origin", ORIGIN)
        .set("Cookie", superAdminCookie)
        .send({ userId: customerId, type: "DEBIT", amount: 150, reason: "Concurrent -150" }),
    ]);
    expect(c1.status).toBe(201);
    expect(c2.status).toBe(201);
    const custAfter = await prisma.user.findUnique({ where: { id: customerId } });
    expect(Number(custAfter?.walletBalance)).toBe(550);

    // Manual payment verification creates Commission + Outbox and is idempotent
    const emailSpy = jest
      .spyOn(mailService, "sendEmail")
      .mockResolvedValue({ delivered: false, mode: "sandbox" });

    const verify1 = await request(app.getHttpServer())
      .patch("/api/v1/admin/finance")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ paymentId: payVerify.id, status: "PAID" });
    expect(verify1.status).toBe(200);
    expect(verify1.body.payment.status).toBe("PAID");

    const verifyDup = await request(app.getHttpServer())
      .patch("/api/v1/admin/finance")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ paymentId: payVerify.id, status: "PAID" });
    expect(verifyDup.status).toBe(200);
    expect(await prisma.commission.count({ where: { bookingId: bkVerify.id } })).toBe(1);
    expect(
      await prisma.notificationOutbox.count({ where: { idempotencyKey: `payment:succeeded:${bkVerify.id}` } })
    ).toBe(1);

    // REFUNDED payment cannot be overwritten
    const { payment: refundedPay } = await createBookingWithPayment({
      price: 400,
      paymentStatus: "REFUNDED",
      txStatus: "REFUNDED",
    });
    expect(
      (
        await request(app.getHttpServer())
          .patch("/api/v1/admin/finance")
          .set("Origin", ORIGIN)
          .set("Cookie", adminCookie)
          .send({ paymentId: refundedPay.id, status: "PAID" })
      ).status
    ).toBe(409);

    // Payout processing requires reference for PAID and delegates to PayoutsService
    const payout = await prisma.payout.create({
      data: { providerId, amount: 900, currency: "INR", status: "PENDING", method: "BANK_TRANSFER" },
    });
    await prisma.commission.updateMany({
      where: { bookingId: bkVerify.id },
      data: { payoutId: payout.id },
    });

    const missingRef = await request(app.getHttpServer())
      .patch("/api/v1/admin/finance")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ payoutId: payout.id, status: "PAID", reference: "   " });
    expect(missingRef.status).toBe(400);

    const paidPayout = await request(app.getHttpServer())
      .patch("/api/v1/admin/finance")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ payoutId: payout.id, status: "PAID", reference: "UTR-3I4-999" });
    expect(paidPayout.status).toBe(200);
    expect(paidPayout.body.payout.status).toBe("PAID");
    expect(
      await prisma.notificationOutbox.count({ where: { idempotencyKey: `payout:${payout.id}:PAID` } })
    ).toBe(1);
    emailSpy.mockRestore();

    expect(await prisma.auditLog.count({ where: { adminId: superAdminId } })).toBeGreaterThanOrEqual(3);
    expect(await prisma.auditLog.count({ where: { adminId } })).toBeGreaterThanOrEqual(2);
  });

  it("handles refund creation, concurrent processing, post-payout enrichment, and gateway failure/retry safety", async () => {
    const { booking: bUnpaid } = await createBookingWithPayment({ price: 300, paymentStatus: "UNPAID" });
    expect(
      (
        await request(app.getHttpServer())
          .post("/api/v1/admin/refunds")
          .set("Origin", ORIGIN)
          .set("Cookie", adminCookie)
          .send({ bookingId: bUnpaid.id, userId: customerId, amount: 300, reason: "Unpaid" })
      ).status
    ).toBe(400);

    // Gateway failure/timeout reverts RefundRequest from PROCESSING -> PENDING and prevents false PROCESSED
    const { booking: bFail, payment: pFail } = await createBookingWithPayment({
      price: 600,
      paymentStatus: "PAID",
      txStatus: "PAID",
    });
    const refFailRes = await request(app.getHttpServer())
      .post("/api/v1/admin/refunds")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ bookingId: bFail.id, userId: customerId, amount: 600, reason: "Gateway timeout test" });
    expect(refFailRes.status).toBe(201);
    const refFailId = refFailRes.body.refund.id as string;

    const failSpy = jest
      .spyOn(StripeGateway.prototype, "refundPayment")
      .mockRejectedValueOnce(new Error("Gateway timeout"));

    const failedProc = await request(app.getHttpServer())
      .patch("/api/v1/admin/refunds")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ id: refFailId, status: "PROCESSED", creditToWallet: true });
    expect(failedProc.status).toBe(502);
    expect((await prisma.refundRequest.findUnique({ where: { id: refFailId } }))?.status).toBe("PENDING");
    expect((await prisma.payment.findUnique({ where: { id: pFail.id } }))?.refundStatus).toBe("FAILED");
    failSpy.mockRestore();

    // Retry succeeds with idempotencyKey and concurrent PATCH yields one 200 and one 409
    const okSpy = jest
      .spyOn(StripeGateway.prototype, "refundPayment")
      .mockResolvedValue({ refunded: true, externalRefundId: "re_p3i4_ok", status: "REFUNDED" });

    const [rA, rB] = await Promise.all([
      request(app.getHttpServer())
        .patch("/api/v1/admin/refunds")
        .set("Origin", ORIGIN)
        .set("Cookie", adminCookie)
        .send({ id: refFailId, status: "PROCESSED", creditToWallet: true }),
      request(app.getHttpServer())
        .patch("/api/v1/admin/refunds")
        .set("Origin", ORIGIN)
        .set("Cookie", adminCookie)
        .send({ id: refFailId, status: "PROCESSED", creditToWallet: true }),
    ]);
    const statuses = [rA.status, rB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);
    expect(okSpy).toHaveBeenCalledTimes(1);
    expect(okSpy).toHaveBeenCalledWith(
      expect.objectContaining({ idempotencyKey: `refund_req_${refFailId}` })
    );
    okSpy.mockRestore();

    expect((await prisma.booking.findUnique({ where: { id: bFail.id } }))?.paymentStatus).toBe("REFUNDED");
    expect((await prisma.payment.findUnique({ where: { id: pFail.id } }))?.status).toBe("REFUNDED");
    expect(
      await prisma.notificationOutbox.count({ where: { idempotencyKey: `refund:${refFailId}:PROCESSED` } })
    ).toBe(1);
    expect(await prisma.walletLedger.count({ where: { referenceId: bFail.id, type: "REFUND" } })).toBe(1);

    // Post-payout reconciliation enrichment on GET /admin/refunds
    const payout = await prisma.payout.create({
      data: { providerId, amount: 540, currency: "INR", status: "PAID", method: "BANK_TRANSFER" },
    });
    await prisma.commission.create({
      data: {
        bookingId: bFail.id,
        providerId,
        grossAmount: 600,
        rate: 10,
        feeAmount: 60,
        netAmount: 540,
        status: "PAID",
        payoutId: payout.id,
      },
    });
    const listRes = await request(app.getHttpServer())
      .get("/api/v1/admin/refunds?page=1&pageSize=20")
      .set("Cookie", adminCookie);
    expect(listRes.status).toBe(200);
    const enriched = listRes.body.refunds.find((r: { id: string }) => r.id === refFailId);
    expect(enriched?.postPayoutReconciliationRequired).toBe(true);
    expect(enriched?.linkedPayoutId).toBe(payout.id);
  });
});
