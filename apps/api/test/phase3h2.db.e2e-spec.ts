import "reflect-metadata";
import crypto from "node:crypto";
import cookieParser from "cookie-parser";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import Stripe from "stripe";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { AuthModule } from "../src/auth/auth.module";
import { PRISMA_CLIENT } from "../src/auth/auth.service";
import { MailService } from "../src/mail/mail.service";
import { RazorpayGateway } from "../src/payments/gateways/razorpay.gateway";
import { StripeGateway } from "../src/payments/gateways/stripe.gateway";

const TEST_DB_URL = process.env.AUTH_TEST_DATABASE_URL;
const describeIfDb = TEST_DB_URL ? describe : describe.skip;
const ORIGIN = "http://localhost:3000";

const STRIPE_TEST_SECRET = "sk_test_phase3h2_dummy_secret_key";
const STRIPE_WEBHOOK_SECRET = "whsec_test_phase3h2_stripe_webhook_secret";
const RZP_TEST_KEY_ID = "rzp_test_phase3h2_key";
const RZP_TEST_KEY_SECRET = "rzp_test_phase3h2_secret";
const RZP_WEBHOOK_SECRET = "rzp_test_phase3h2_webhook_secret";

function extractCookie(res: request.Response): string {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const found = list.find((c) => c.startsWith("crescent_session="));
  return found ? found.split(";")[0] : "";
}

function signStripePayload(rawBody: string, secret = STRIPE_WEBHOOK_SECRET): string {
  const stripe = new Stripe(STRIPE_TEST_SECRET);
  return stripe.webhooks.generateTestHeaderString({
    payload: rawBody,
    secret,
  });
}

function signRazorpayPayload(rawBody: string, secret = RZP_WEBHOOK_SECRET): string {
  return crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
}

describeIfDb("Phase 3H.2 PaymentsModule — Real HTTP RawBody & PostgreSQL (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let mailService: MailService;

  let customer1Id = "";
  let customer1Cookie = "";
  let customer2Cookie = "";
  let providerId = "";
  let categoryId = "";
  let serviceId = "";

  async function cleanPhase3h2Rows() {
    const users = await prisma.user.findMany({
      where: { email: { startsWith: "p3h2-" } },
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
      await prisma.commission.deleteMany({
        where: { providerId: { in: userIds } },
      });
      await prisma.payment.deleteMany({
        where: { userId: { in: userIds } },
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
      where: { slug: "p3h2-category" },
    });
  }

  async function registerAndLogin(
    email: string,
    role: "CUSTOMER" | "PROVIDER",
    name: string
  ) {
    const reg = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", ORIGIN)
      .send({
        firstName: "P3H2",
        lastName: name,
        email,
        password: "Password123!",
        role,
        businessName: role === "PROVIDER" ? `Biz ${name}` : undefined,
      });
    expect(reg.status).toBe(201);
    return {
      id: reg.body.user.id as string,
      cookie: extractCookie(reg),
    };
  }

  async function createTestBooking(
    customerId: string,
    totalPrice = 1000,
    paymentStatus: "UNPAID" | "PAID" = "UNPAID"
  ) {
    const now = Date.now() + Math.floor(Math.random() * 10000);
    return prisma.booking.create({
      data: {
        bookingNumber: `P3H2-${now}`,
        customerId,
        providerId,
        serviceId,
        startDate: new Date(now + 86_400_000),
        endDate: new Date(now + 90_000_000),
        totalPrice,
        platformFee: totalPrice * 0.1,
        providerEarnings: totalPrice * 0.9,
        currency: "INR",
        status: paymentStatus === "PAID" ? "PAID" : "PAY_TO_CONFIRM",
        paymentStatus,
      },
    });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB_URL;
    process.env.AUTH_SECRET =
      process.env.AUTH_SECRET || "test-crescent-auth-secret-at-least-32-chars!!";
    process.env.TRUST_PROXY_HEADERS = "true";
    process.env.PAYMENT_GATEWAY = "stripe";
    process.env.STRIPE_SECRET_KEY = STRIPE_TEST_SECRET;
    process.env.STRIPE_WEBHOOK_SECRET = STRIPE_WEBHOOK_SECRET;
    process.env.RAZORPAY_KEY_ID = RZP_TEST_KEY_ID;
    process.env.RAZORPAY_KEY_SECRET = RZP_TEST_KEY_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = RZP_WEBHOOK_SECRET;

    prisma = new PrismaClient({
      datasources: { db: { url: TEST_DB_URL } },
    });
    await prisma.$connect();
    await cleanPhase3h2Rows();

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

    const p = await registerAndLogin("p3h2-provider@crescent.test", "PROVIDER", "Provider");
    providerId = p.id;

    const c1 = await registerAndLogin("p3h2-cust1@crescent.test", "CUSTOMER", "CustOne");
    customer1Id = c1.id;
    customer1Cookie = c1.cookie;

    const c2 = await registerAndLogin("p3h2-cust2@crescent.test", "CUSTOMER", "CustTwo");
    customer2Cookie = c2.cookie;

    const cat = await prisma.category.create({
      data: { name: "P3H2 Category", slug: "p3h2-category" },
    });
    categoryId = cat.id;

    const svc = await prisma.service.create({
      data: {
        providerId,
        categoryId,
        title: "P3H2 Service",
        slug: `p3h2-service-${Date.now()}`,
        description: "Phase 3H.2 test service",
        price: 1000,
        durationMinutes: 60,
        status: "PUBLISHED",
      },
    });
    serviceId = svc.id;
  });

  afterAll(async () => {
    await cleanPhase3h2Rows();
    await prisma.$disconnect();
    await app.close();
  });

  it("enforces rawBody signature verification, rejects tampering/reserialization, and skips browser guards on webhooks", async () => {
    const booking = await createTestBooking(customer1Id, 1200);
    const tx = await prisma.payment.create({
      data: {
        bookingId: booking.id,
        userId: customer1Id,
        gateway: "stripe",
        amount: 1200,
        currency: "INR",
        status: "PENDING",
        method: "STRIPE",
        gatewayOrderId: `cs_raw_${Date.now()}`,
      },
    });

    // Deliberately non-compact formatting to prove rawBody bytes are preserved verbatim
    const rawStripeBody = `{
  "id": "evt_raw_stripe_${Date.now()}",
  "object": "event",
  "type": "checkout.session.completed",
  "data": {
    "object": {
      "id": "${tx.gatewayOrderId}",
      "object": "checkout.session",
      "payment_intent": "pi_raw_123",
      "payment_status": "paid",
      "amount_total": 120000,
      "currency": "inr",
      "metadata": {
        "bookingId": "${booking.id}",
        "internalTransactionId": "${tx.id}"
      }
    }
  }
}`;
    const validStripeSig = signStripePayload(rawStripeBody);

    // Reserializing (compact JSON) with original signature MUST fail
    const reserializedBody = JSON.stringify(JSON.parse(rawStripeBody));
    const reserializedRes = await request(app.getHttpServer())
      .post("/api/v1/payments/webhook")
      .set("stripe-signature", validStripeSig)
      .set("Content-Type", "application/json")
      .send(reserializedBody);
    expect(reserializedRes.status).toBe(400);

    // Tampered body MUST fail
    const tamperedRes = await request(app.getHttpServer())
      .post("/api/v1/payments/webhook/stripe")
      .set("stripe-signature", validStripeSig)
      .set("Content-Type", "application/json")
      .send(rawStripeBody.replace("120000", "100"));
    expect(tamperedRes.status).toBe(400);

    // Invalid signature MUST fail
    const badSigRes = await request(app.getHttpServer())
      .post("/api/v1/payments/webhook/stripe")
      .set("stripe-signature", "t=123,v1=deadbeef")
      .set("Content-Type", "application/json")
      .send(rawStripeBody);
    expect(badSigRes.status).toBe(400);

    // Missing signature MUST fail
    const missingSigRes = await request(app.getHttpServer())
      .post("/api/v1/payments/webhook/stripe")
      .set("Content-Type", "application/json")
      .send(rawStripeBody);
    expect(missingSigRes.status).toBe(400);

    // Valid rawBody succeeds WITHOUT Origin header or session cookie
    const emailSpy = jest
      .spyOn(mailService, "sendEmail")
      .mockResolvedValue({ delivered: false, mode: "sandbox" });

    const validRes = await request(app.getHttpServer())
      .post("/api/v1/payments/webhook")
      .set("stripe-signature", validStripeSig)
      .set("Content-Type", "application/json")
      .send(rawStripeBody);
    expect(validRes.status).toBe(200);
    expect(validRes.body).toEqual({ received: true });
    emailSpy.mockRestore();

    // Missing rawBody (Nest app without rawBody: true) must fail closed with 400
    const noRawModule = await Test.createTestingModule({
      imports: [AppModule, AuthModule],
    })
      .overrideProvider(PRISMA_CLIENT)
      .useValue(prisma)
      .compile();
    const noRawApp = noRawModule.createNestApplication();
    noRawApp.use(cookieParser());
    noRawApp.setGlobalPrefix("api/v1");
    await noRawApp.init();
    try {
      const noRawRes = await request(noRawApp.getHttpServer())
        .post("/api/v1/payments/webhook/stripe")
        .set("stripe-signature", validStripeSig)
        .set("Content-Type", "application/json")
        .send(rawStripeBody);
      expect(noRawRes.status).toBe(400);
      expect(noRawRes.body.error).toContain("Raw webhook body is required");
    } finally {
      await noRawApp.close();
    }
  });

  it("handles checkout auth, OriginGuard, ownership, reuse, concurrency, failure, and production Sandbox restriction", async () => {
    const booking = await createTestBooking(customer1Id, 800);
    const paidBooking = await createTestBooking(customer1Id, 800, "PAID");

    const unauth = await request(app.getHttpServer())
      .post("/api/v1/payments/checkout")
      .set("Origin", ORIGIN)
      .send({ bookingId: booking.id });
    expect(unauth.status).toBe(401);

    const noOrigin = await request(app.getHttpServer())
      .post("/api/v1/payments/checkout")
      .set("Cookie", customer1Cookie)
      .send({ bookingId: booking.id });
    expect(noOrigin.status).toBe(403);

    const otherOwner = await request(app.getHttpServer())
      .post("/api/v1/payments/checkout")
      .set("Origin", ORIGIN)
      .set("Cookie", customer2Cookie)
      .send({ bookingId: booking.id });
    expect(otherOwner.status).toBe(404);

    const missingBooking = await request(app.getHttpServer())
      .post("/api/v1/payments/checkout")
      .set("Origin", ORIGIN)
      .set("Cookie", customer1Cookie)
      .send({ bookingId: "non-existent-booking" });
    expect(missingBooking.status).toBe(404);

    const alreadyPaid = await request(app.getHttpServer())
      .post("/api/v1/payments/checkout")
      .set("Origin", ORIGIN)
      .set("Cookie", customer1Cookie)
      .send({ bookingId: paidBooking.id });
    expect(alreadyPaid.status).toBe(400);

    // Gateway failure marks PENDING payment FAILED and returns 500
    const failSpy = jest
      .spyOn(StripeGateway.prototype, "createCheckout")
      .mockRejectedValueOnce(new Error("Simulated Stripe outage"));
    const failRes = await request(app.getHttpServer())
      .post("/api/v1/payments/checkout")
      .set("Origin", ORIGIN)
      .set("Cookie", customer1Cookie)
      .send({ bookingId: booking.id, amount: 1 });
    expect(failRes.status).toBe(500);
    failSpy.mockRestore();

    // Concurrent checkout requests: 1 creates, 1 hits 409 in-progress (no duplicate PENDING rows)
    const createSpy = jest
      .spyOn(StripeGateway.prototype, "createCheckout")
      .mockImplementation(async (input) => ({
        gateway: "stripe",
        internalTransactionId: input.internalTransactionId,
        externalOrderId: `cs_test_${input.internalTransactionId}`,
        checkoutUrl: "https://checkout.stripe.test/session",
        status: "PENDING",
        rawMetadata: { sessionId: `cs_test_${input.internalTransactionId}` },
      }));

    const [cA, cB] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/payments/checkout")
        .set("Origin", ORIGIN)
        .set("Cookie", customer1Cookie)
        .send({ bookingId: booking.id, totalPrice: 1 }),
      request(app.getHttpServer())
        .post("/api/v1/payments/checkout")
        .set("Origin", ORIGIN)
        .set("Cookie", customer1Cookie)
        .send({ bookingId: booking.id, totalPrice: 1 }),
    ]);
    const concStatuses = [cA.status, cB.status].sort((a, b) => a - b);
    expect([[200, 409], [200, 200]]).toContainEqual(concStatuses);
    if (cA.status === 200 && cB.status === 200) {
      expect(cA.body.transactionId).toBe(cB.body.transactionId);
    }

    const okCheckout = cA.status === 200 ? cA.body : cB.body;
    expect(okCheckout.ok).toBe(true);
    expect(okCheckout.gateway).toBe("stripe");
    expect(okCheckout.status).toBe("PENDING");
    expect(
      await prisma.payment.count({ where: { bookingId: booking.id, status: "PENDING" } })
    ).toBe(1);

    // Reuse existing PENDING transaction
    const reused = await request(app.getHttpServer())
      .post("/api/v1/payments/checkout")
      .set("Origin", ORIGIN)
      .set("Cookie", customer1Cookie)
      .send({ bookingId: booking.id });
    expect(reused.status).toBe(200);
    expect(reused.body.transactionId).toBe(okCheckout.transactionId);
    expect(createSpy).toHaveBeenCalledTimes(1);
    createSpy.mockRestore();

    // Production mode without live credentials must NOT fall back to SandboxGateway
    const prevNodeEnv = process.env.NODE_ENV;
    const prevStripeKey = process.env.STRIPE_SECRET_KEY;
    const prevCorsOrigin = process.env.CORS_ORIGIN;
    process.env.NODE_ENV = "production";
    process.env.STRIPE_SECRET_KEY = "";
    process.env.CORS_ORIGIN = ORIGIN;
    try {
      const prodRes = await request(app.getHttpServer())
        .post("/api/v1/payments/checkout")
        .set("Origin", ORIGIN)
        .set("Cookie", customer1Cookie)
        .send({ bookingId: booking.id });
      expect(prodRes.status).toBe(503);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      process.env.STRIPE_SECRET_KEY = prevStripeKey;
      if (prevCorsOrigin === undefined) {
        delete process.env.CORS_ORIGIN;
      } else {
        process.env.CORS_ORIGIN = prevCorsOrigin;
      }
    }
  });

  it("enforces status ownership and payment verification (Stripe, Razorpay, 409 mismatch, idempotency)", async () => {
    const bStripe = await createTestBooking(customer1Id, 950);
    const pStripe = await prisma.payment.create({
      data: {
        bookingId: bStripe.id,
        userId: customer1Id,
        gateway: "stripe",
        amount: 950,
        currency: "INR",
        status: "PENDING",
        method: "STRIPE",
        gatewayOrderId: `cs_verify_${Date.now()}`,
      },
    });

    // Status checks
    expect((await request(app.getHttpServer()).get(`/api/v1/payments/status?transactionId=${pStripe.id}`)).status).toBe(401);
    expect(
      (
        await request(app.getHttpServer())
          .get(`/api/v1/payments/status?transactionId=${pStripe.id}`)
          .set("Cookie", customer2Cookie)
      ).status
    ).toBe(404);
    expect(
      (
        await request(app.getHttpServer())
          .get("/api/v1/payments/status?transactionId=missing-tx")
          .set("Cookie", customer1Cookie)
      ).status
    ).toBe(404);

    const statusSpy = jest
      .spyOn(StripeGateway.prototype, "getPaymentStatus")
      .mockResolvedValueOnce({ externalOrderId: pStripe.gatewayOrderId!, status: "PENDING" });
    const statusOk = await request(app.getHttpServer())
      .get(`/api/v1/payments/status?transactionId=${pStripe.id}`)
      .set("Cookie", customer1Cookie);
    expect(statusOk.status).toBe(200);
    expect(statusOk.body).toEqual({
      transactionId: pStripe.id,
      gateway: "stripe",
      status: "PENDING",
      refundStatus: "NONE",
    });
    statusSpy.mockRestore();

    // Verify guards & ownership
    expect(
      (
        await request(app.getHttpServer())
          .post("/api/v1/payments/verify")
          .set("Cookie", customer1Cookie)
          .send({ transactionId: pStripe.id })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app.getHttpServer())
          .post("/api/v1/payments/verify")
          .set("Origin", ORIGIN)
          .set("Cookie", customer2Cookie)
          .send({ transactionId: pStripe.id })
      ).status
    ).toBe(404);

    // Global switch set to razorpay, but verifying Stripe payment must STILL use StripeGateway
    process.env.PAYMENT_GATEWAY = "razorpay";

    // Amount mismatch -> 409
    const mismatchAmtSpy = jest
      .spyOn(StripeGateway.prototype, "verifyPayment")
      .mockResolvedValueOnce({
        verified: true,
        status: "PAID",
        externalPaymentId: "pi_amt_mismatch",
        amount: 500,
        currency: "INR",
      });
    const amtMismatchRes = await request(app.getHttpServer())
      .post("/api/v1/payments/verify")
      .set("Origin", ORIGIN)
      .set("Cookie", customer1Cookie)
      .send({ transactionId: pStripe.id });
    expect(amtMismatchRes.status).toBe(409);
    mismatchAmtSpy.mockRestore();

    // Currency mismatch -> 409
    const mismatchCurrSpy = jest
      .spyOn(StripeGateway.prototype, "verifyPayment")
      .mockResolvedValueOnce({
        verified: true,
        status: "PAID",
        externalPaymentId: "pi_curr_mismatch",
        amount: 950,
        currency: "USD",
      });
    const currMismatchRes = await request(app.getHttpServer())
      .post("/api/v1/payments/verify")
      .set("Origin", ORIGIN)
      .set("Cookie", customer1Cookie)
      .send({ transactionId: pStripe.id });
    expect(currMismatchRes.status).toBe(409);
    mismatchCurrSpy.mockRestore();

    // Valid Stripe verify + duplicate verify idempotency
    const emailSpy = jest
      .spyOn(mailService, "sendEmail")
      .mockResolvedValue({ delivered: false, mode: "sandbox" });
    const verifyStripeSpy = jest
      .spyOn(StripeGateway.prototype, "verifyPayment")
      .mockResolvedValueOnce({
        verified: true,
        status: "PAID",
        externalPaymentId: "pi_ok_stripe",
        amount: 950,
        currency: "INR",
      });

    const v1 = await request(app.getHttpServer())
      .post("/api/v1/payments/verify")
      .set("Origin", ORIGIN)
      .set("Cookie", customer1Cookie)
      .send({ transactionId: pStripe.id });
    expect(v1.status).toBe(200);
    expect(v1.body.verified).toBe(true);
    expect(v1.body.status).toBe("PAID");

    const v2 = await request(app.getHttpServer())
      .post("/api/v1/payments/verify")
      .set("Origin", ORIGIN)
      .set("Cookie", customer1Cookie)
      .send({ transactionId: pStripe.id });
    expect(v2.status).toBe(200);
    expect(v2.body.status).toBe("PAID");
    expect(verifyStripeSpy).toHaveBeenCalledTimes(1);
    expect(emailSpy).toHaveBeenCalledTimes(1);

    const commCount = await prisma.commission.count({ where: { bookingId: bStripe.id } });
    expect(commCount).toBe(1);
    verifyStripeSpy.mockRestore();
    emailSpy.mockRestore();
    process.env.PAYMENT_GATEWAY = "stripe";

    // Razorpay verification
    const bRzp = await createTestBooking(customer1Id, 600);
    const pRzp = await prisma.payment.create({
      data: {
        bookingId: bRzp.id,
        userId: customer1Id,
        gateway: "razorpay",
        amount: 600,
        currency: "INR",
        status: "PENDING",
        method: "RAZORPAY",
        gatewayOrderId: `order_rzp_${Date.now()}`,
      },
    });

    const rzpVerifySpy = jest
      .spyOn(RazorpayGateway.prototype, "verifyPayment")
      .mockResolvedValueOnce({
        verified: true,
        status: "PAID",
        externalPaymentId: "pay_rzp_123",
        amount: 600,
        currency: "INR",
      });
    const emailSpy2 = jest
      .spyOn(mailService, "sendEmail")
      .mockResolvedValue({ delivered: false, mode: "sandbox" });

    const rzpRes = await request(app.getHttpServer())
      .post("/api/v1/payments/verify")
      .set("Origin", ORIGIN)
      .set("Cookie", customer1Cookie)
      .send({
        transactionId: pRzp.id,
        externalPaymentId: "pay_rzp_123",
        signature: "sig_rzp_123",
      });
    expect(rzpRes.status).toBe(200);
    expect(rzpRes.body.verified).toBe(true);
    expect(rzpRes.body.status).toBe("PAID");
    rzpVerifySpy.mockRestore();
    emailSpy2.mockRestore();
  });

  it("handles webhook idempotency, concurrency, unsupported gateway, failed/refunded/out-of-order transitions, and DB error propagation", async () => {
    const unsupported = await request(app.getHttpServer())
      .post("/api/v1/payments/webhook/paypal")
      .set("Content-Type", "application/json")
      .send("{}");
    expect(unsupported.status).toBe(400);

    // Concurrent Razorpay capture webhook -> 1 processes, 1 returns duplicate: true, 1 Commission, 1 Outbox
    const bConc = await createTestBooking(customer1Id, 700);
    const pConc = await prisma.payment.create({
      data: {
        bookingId: bConc.id,
        userId: customer1Id,
        gateway: "razorpay",
        amount: 700,
        currency: "INR",
        status: "PENDING",
        method: "RAZORPAY",
        gatewayOrderId: `order_conc_${Date.now()}`,
      },
    });
    const rzpEventId = `evt_rzp_conc_${Date.now()}`;
    const rzpBody = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: `pay_conc_${Date.now()}`,
            order_id: pConc.gatewayOrderId,
            amount: 70000,
            currency: "INR",
            notes: { bookingId: bConc.id, internalTransactionId: pConc.id },
          },
        },
      },
    });
    const rzpSig = signRazorpayPayload(rzpBody);

    const emailSpy = jest
      .spyOn(mailService, "sendEmail")
      .mockResolvedValue({ delivered: false, mode: "sandbox" });

    const [wA, wB] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/payments/webhook")
        .set("x-razorpay-signature", rzpSig)
        .set("x-razorpay-event-id", rzpEventId)
        .set("Content-Type", "application/json")
        .send(rzpBody),
      request(app.getHttpServer())
        .post("/api/v1/payments/webhook/razorpay")
        .set("x-razorpay-signature", rzpSig)
        .set("x-razorpay-event-id", rzpEventId)
        .set("Content-Type", "application/json")
        .send(rzpBody),
    ]);
    expect(wA.status).toBe(200);
    expect(wB.status).toBe(200);
    const dupFlags = [Boolean(wA.body.duplicate), Boolean(wB.body.duplicate)].sort();
    expect(dupFlags).toEqual([false, true]);
    expect(await prisma.commission.count({ where: { bookingId: bConc.id } })).toBe(1);
    expect(
      await prisma.notificationOutbox.count({
        where: { idempotencyKey: `payment:succeeded:${bConc.id}` },
      })
    ).toBe(1);
    emailSpy.mockRestore();

    // Out-of-order payment.failed on already PAID payment MUST NOT overwrite PAID
    const failOnPaidBody = JSON.stringify({
      event: "payment.failed",
      payload: {
        payment: {
          entity: {
            id: "pay_ooo_fail",
            order_id: pConc.gatewayOrderId,
          },
        },
      },
    });
    const failOnPaidRes = await request(app.getHttpServer())
      .post("/api/v1/payments/webhook/razorpay")
      .set("x-razorpay-signature", signRazorpayPayload(failOnPaidBody))
      .set("x-razorpay-event-id", `evt_ooo_fail_${Date.now()}`)
      .set("Content-Type", "application/json")
      .send(failOnPaidBody);
    expect(failOnPaidRes.status).toBe(200);
    const paymentStillPaid = await prisma.payment.findUnique({ where: { id: pConc.id } });
    expect(paymentStillPaid?.status).toBe("PAID");

    // payment.refunded transitions PAID -> REFUNDED & booking -> CANCELLED
    const payEntity = JSON.parse(rzpBody).payload.payment.entity.id as string;
    const refundBody = JSON.stringify({
      event: "refund.processed",
      payload: {
        refund: {
          entity: {
            id: `rfnd_${Date.now()}`,
            payment_id: payEntity,
          },
        },
      },
    });
    const refundRes = await request(app.getHttpServer())
      .post("/api/v1/payments/webhook/razorpay")
      .set("x-razorpay-signature", signRazorpayPayload(refundBody))
      .set("x-razorpay-event-id", `evt_refund_${Date.now()}`)
      .set("Content-Type", "application/json")
      .send(refundBody);
    expect(refundRes.status).toBe(200);
    const refundedPay = await prisma.payment.findUnique({ where: { id: pConc.id } });
    const cancelledBooking = await prisma.booking.findUnique({ where: { id: bConc.id } });
    expect(refundedPay?.status).toBe("REFUNDED");
    expect(cancelledBooking?.paymentStatus).toBe("REFUNDED");
    expect(cancelledBooking?.status).toBe("CANCELLED");

    // Legitimate payment.failed on PENDING payment -> FAILED
    const bFail = await createTestBooking(customer1Id, 450);
    const pFail = await prisma.payment.create({
      data: {
        bookingId: bFail.id,
        userId: customer1Id,
        gateway: "razorpay",
        amount: 450,
        currency: "INR",
        status: "PENDING",
        method: "RAZORPAY",
        gatewayOrderId: `order_fail_${Date.now()}`,
      },
    });
    const failBody = JSON.stringify({
      event: "payment.failed",
      payload: {
        payment: {
          entity: { id: "pay_fail_1", order_id: pFail.gatewayOrderId },
        },
      },
    });
    const failRes = await request(app.getHttpServer())
      .post("/api/v1/payments/webhook/razorpay")
      .set("x-razorpay-signature", signRazorpayPayload(failBody))
      .set("x-razorpay-event-id", `evt_fail_${Date.now()}`)
      .set("Content-Type", "application/json")
      .send(failBody);
    expect(failRes.status).toBe(200);
    expect((await prisma.payment.findUnique({ where: { id: pFail.id } }))?.status).toBe("FAILED");
    expect((await prisma.booking.findUnique({ where: { id: bFail.id } }))?.paymentStatus).toBe("FAILED");

    // Unrelated DB errors are NOT swallowed as 400
    const dbErrSpy = jest
      .spyOn(prisma, "$transaction")
      .mockRejectedValueOnce(new Error("Simulated PostgreSQL connection drop"));
    const dbErrRes = await request(app.getHttpServer())
      .post("/api/v1/payments/webhook/razorpay")
      .set("x-razorpay-signature", signRazorpayPayload(failBody))
      .set("x-razorpay-event-id", `evt_dberr_${Date.now()}`)
      .set("Content-Type", "application/json")
      .send(failBody);
    expect(dbErrRes.status).toBe(500);
    dbErrSpy.mockRestore();
  });
});
