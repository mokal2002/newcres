import fs from "node:fs";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import Stripe from "stripe";
import { PrismaClient } from "@prisma/client";
import { StripeGateway } from "../src/lib/payments/gateways/stripe-gateway";
import { RazorpayGateway } from "../src/lib/payments/gateways/razorpay-gateway";
import { SandboxGateway } from "../src/lib/payments/gateways/sandbox-gateway";
import { PaymentService } from "../src/lib/payments/payment-service";

const prisma = new PrismaClient();
const BASE = "http://localhost:3000";

async function login(email: string, password = (process.env.QA_SEED_PASSWORD || (() => { const m = fs.existsSync(".env") ? fs.readFileSync(".env", "utf8").match(/^QA_SEED_PASSWORD="?([^"\r\n]+)"?/m) : null; return m ? m[1] : ""; })())) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const sc = res.headers.get("set-cookie") || "";
  const m = sc.match(/truelysell_session=[^;]+/);
  return { status: res.status, cookie: m ? m[0] : "", json: await res.json() };
}

async function main() {
  let passed = 0;
  function pass(msg: string) {
    passed += 1;
    console.log(`[PASS] ${msg}`);
  }

  // 1. SandboxGateway production guard
  const origEnv = process.env.NODE_ENV;
  (process.env as Record<string, string | undefined>).NODE_ENV = "production";
  const sandbox = new SandboxGateway();
  assert.equal(sandbox.isConfigured(), false);
  await assert.rejects(() =>
    sandbox.createCheckout({
      internalTransactionId: "tx_prod_block",
      bookingId: "bk_1",
      bookingNumber: "TS-1",
      amount: 100,
      currency: "GBP",
      customerEmail: "a@b.com",
      customerName: "A",
      serviceTitle: "S",
      description: "D",
      successUrl: "http://localhost:3000/ok",
      cancelUrl: "http://localhost:3000/cancel",
    })
  );
  const prodVerify = await sandbox.verifyPayment({
    internalTransactionId: "tx_1",
    externalOrderId: "ord_1",
  });
  assert.equal(prodVerify.verified, false);
  assert.equal(prodVerify.status, "FAILED");
  (process.env as Record<string, string | undefined>).NODE_ENV = origEnv;
  pass("SandboxGateway strictly blocked in NODE_ENV=production");

  // 2. StripeGateway webhook verification (valid + invalid + failed + refunded)
  process.env.STRIPE_SECRET_KEY = "sk_test_mock_key";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_mock_secret";
  const stripeGw = new StripeGateway();
  assert.deepEqual(stripeGw.getSupportedPaymentMethods(), ["CARD", "APPLE_PAY", "GOOGLE_PAY"]);

  const stripeSdk = new Stripe("sk_test_mock_key");
  const okBody = JSON.stringify({
    id: "evt_stripe_ok_1",
    object: "event",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_test_ok_1",
        payment_intent: "pi_test_ok_1",
        amount_total: 12000,
        currency: "gbp",
        metadata: { bookingId: "bk_s1", internalTransactionId: "tx_s1" },
      },
    },
  });
  const okSig = stripeSdk.webhooks.generateTestHeaderString({
    payload: okBody,
    secret: process.env.STRIPE_WEBHOOK_SECRET,
  });
  const okEvent = await stripeGw.verifyWebhook({
    rawBody: okBody,
    headers: new Headers({ "stripe-signature": okSig }),
  });
  assert.equal(okEvent.eventType, "payment.succeeded");
  assert.equal(okEvent.externalPaymentId, "pi_test_ok_1");
  pass("StripeGateway verifies checkout.session.completed webhook");

  await assert.rejects(() =>
    stripeGw.verifyWebhook({
      rawBody: okBody,
      headers: new Headers({ "stripe-signature": "t=1,v1=invalid" }),
    })
  );
  pass("StripeGateway rejects invalid webhook signature");

  const failBody = JSON.stringify({
    id: "evt_stripe_fail_1",
    object: "event",
    type: "payment_intent.payment_failed",
    data: { object: { id: "pi_fail_1" } },
  });
  const failSig = stripeSdk.webhooks.generateTestHeaderString({
    payload: failBody,
    secret: process.env.STRIPE_WEBHOOK_SECRET,
  });
  const failEvent = await stripeGw.verifyWebhook({
    rawBody: failBody,
    headers: new Headers({ "stripe-signature": failSig }),
  });
  assert.equal(failEvent.eventType, "payment.failed");
  pass("StripeGateway maps payment_intent.payment_failed -> payment.failed");

  // 3. RazorpayGateway full adapter test (mocked HTTP fetch)
  process.env.RAZORPAY_KEY_ID = "rzp_test_mock_id";
  process.env.RAZORPAY_KEY_SECRET = "rzp_test_mock_secret";
  process.env.RAZORPAY_WEBHOOK_SECRET = "rzp_whsec_mock_secret";
  const rzpGw = new RazorpayGateway();
  assert.deepEqual(rzpGw.getSupportedPaymentMethods(), ["UPI", "CARD", "NETBANKING", "WALLET"]);

  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL) => {
    const u = String(url);
    if (u.endsWith("/v1/orders")) {
      return new Response(JSON.stringify({ id: "order_rzp_123", receipt: "tx_r1" }), { status: 200 });
    }
    if (u.includes("/v1/payments/pay_rzp_123/refund")) {
      return new Response(JSON.stringify({ id: "rfnd_rzp_123", status: "processed" }), { status: 200 });
    }
    if (u.includes("/v1/payments/pay_rzp_123")) {
      return new Response(
        JSON.stringify({ id: "pay_rzp_123", status: "captured", amount: 12000, currency: "INR" }),
        { status: 200 }
      );
    }
    if (u.includes("/v1/orders/order_rzp_123")) {
      return new Response(JSON.stringify({ id: "order_rzp_123", status: "paid" }), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;

  try {
    const rzpCheckout = await rzpGw.createCheckout({
      internalTransactionId: "tx_r1",
      bookingId: "bk_r1",
      bookingNumber: "TS-R1",
      amount: 120,
      currency: "INR",
      customerEmail: "c@qa.local",
      customerName: "Cust",
      serviceTitle: "Cleaning",
      description: "Test",
      successUrl: "http://localhost:3000/ok",
      cancelUrl: "http://localhost:3000/cancel",
    });
    assert.equal(rzpCheckout.externalOrderId, "order_rzp_123");
    assert.equal(rzpCheckout.clientPayload?.keyId, "rzp_test_mock_id");
    assert.equal((rzpCheckout.clientPayload as Record<string, unknown>)?.keySecret, undefined);
    pass("RazorpayGateway.createCheckout creates order & never leaks secret");

    const rzpSig = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update("order_rzp_123|pay_rzp_123")
      .digest("hex");
    const rzpVer = await rzpGw.verifyPayment({
      internalTransactionId: "tx_r1",
      externalOrderId: "order_rzp_123",
      externalPaymentId: "pay_rzp_123",
      signature: rzpSig,
    });
    assert.equal(rzpVer.verified, true);
    assert.equal(rzpVer.status, "PAID");
    pass("RazorpayGateway.verifyPayment verifies HMAC-SHA256 & captured status");

    const badRzpVer = await rzpGw.verifyPayment({
      internalTransactionId: "tx_r1",
      externalOrderId: "order_rzp_123",
      externalPaymentId: "pay_rzp_123",
      signature: "deadbeef".repeat(8),
    });
    assert.equal(badRzpVer.verified, false);
    pass("RazorpayGateway.verifyPayment rejects tampered signature");

    const rzpWhBody = JSON.stringify({
      event: "payment.captured",
      payload: { payment: { entity: { id: "pay_rzp_123", order_id: "order_rzp_123", amount: 12000, currency: "INR" } } },
    });
    const rzpWhSig = crypto
      .createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET)
      .update(rzpWhBody)
      .digest("hex");
    const rzpWhEvt = await rzpGw.verifyWebhook({
      rawBody: rzpWhBody,
      headers: new Headers({ "x-razorpay-signature": rzpWhSig, "x-razorpay-event-id": "evt_rzp_1" }),
    });
    assert.equal(rzpWhEvt.eventType, "payment.succeeded");
    pass("RazorpayGateway.verifyWebhook verifies x-razorpay-signature");

    const rzpRefund = await rzpGw.refundPayment({
      externalPaymentId: "pay_rzp_123",
      amount: 120,
      currency: "INR",
    });
    assert.equal(rzpRefund.refunded, true);
    assert.equal(rzpRefund.externalRefundId, "rfnd_rzp_123");
    pass("RazorpayGateway.refundPayment processes refund cleanly");
  } finally {
    globalThis.fetch = realFetch;
  }

  // 4. Gateway switching & original gateway retention in PostgreSQL
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;
  const cust = await login("qa-customer-1@crescent.local");
  const custId = cust.json.user.id;
  const svc = await prisma.service.findUnique({ where: { slug: "qa-deep-clean-service" } });
  assert.ok(svc, "QA service exists");

  const booking = await prisma.booking.create({
    data: {
      bookingNumber: `TS-AUD-${Date.now().toString().slice(-5)}`,
      serviceId: svc.id,
      customerId: custId,
      providerId: svc.providerId,
      status: "PAY_TO_CONFIRM",
      paymentStatus: "UNPAID",
      startDate: new Date(Date.now() + 21 * 86_400_000),
      timeSlot: "11:00",
      totalPrice: 120,
      platformFee: 12,
      providerEarnings: 108,
    },
  });

  const stripePendingTx = await prisma.payment.create({
    data: {
      bookingId: booking.id,
      userId: custId,
      gateway: "stripe",
      amount: 120,
      currency: "GBP",
      status: "PENDING",
      method: "STRIPE",
      externalId: `cs_switch_${Date.now()}`,
      gatewayOrderId: `cs_switch_${Date.now()}`,
    },
  });

  // Switch active env gateway Stripe -> Razorpay
  process.env.PAYMENT_GATEWAY = "razorpay";
  // Clear live stripe key so if it mistakenly called Stripe instead of returning DB state / or check status gateway field
  const stAfterSwitch = await PaymentService.getTransactionStatus(stripePendingTx.id, custId);
  assert.equal(stAfterSwitch.gateway, "stripe");
  pass("Gateway switch Stripe -> Razorpay retains original gateway='stripe' on pending transaction");

  // Switch Razorpay -> Stripe and check a Razorpay transaction
  const rzpPendingTx = await prisma.payment.create({
    data: {
      bookingId: booking.id,
      userId: custId,
      gateway: "razorpay",
      amount: 120,
      currency: "INR",
      status: "PENDING",
      method: "RAZORPAY",
      externalId: `order_switch_${Date.now()}`,
      gatewayOrderId: `order_switch_${Date.now()}`,
    },
  });
  process.env.PAYMENT_GATEWAY = "stripe";
  const stAfterSwitchBack = await PaymentService.getTransactionStatus(rzpPendingTx.id, custId);
  assert.equal(stAfterSwitchBack.gateway, "razorpay");
  pass("Gateway switch Razorpay -> Stripe retains original gateway='razorpay' on pending transaction");

  // 5. Concurrent checkout race test against live dev server (sandbox mode)
  const raceBooking = await prisma.booking.create({
    data: {
      bookingNumber: `TS-RACE-${Date.now().toString().slice(-5)}`,
      serviceId: svc.id,
      customerId: custId,
      providerId: svc.providerId,
      status: "PAY_TO_CONFIRM",
      paymentStatus: "UNPAID",
      startDate: new Date(Date.now() + 22 * 86_400_000),
      timeSlot: "15:00",
      totalPrice: 120,
      platformFee: 12,
      providerEarnings: 108,
    },
  });

  const [c1, c2] = await Promise.all([
    fetch(`${BASE}/api/payments/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust.cookie },
      body: JSON.stringify({ bookingId: raceBooking.id }),
    }),
    fetch(`${BASE}/api/payments/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cust.cookie },
      body: JSON.stringify({ bookingId: raceBooking.id }),
    }),
  ]);
  const paidCount = await prisma.payment.count({
    where: { bookingId: raceBooking.id, status: "PAID" },
  });
  const comm = await prisma.commission.findUnique({ where: { bookingId: raceBooking.id } });
  console.log(`Concurrent checkout statuses: ${c1.status}, ${c2.status}; PAID rows=${paidCount}`);
  assert.equal(paidCount, 1, "Concurrent checkout must produce exactly 1 PAID payment");
  assert.equal(Number(comm?.feeAmount), 12);
  assert.equal(Number(comm?.netAmount), 108);
  pass("Concurrent checkout produces exactly 1 PAID Payment & accurate 10%/90% Commission");

  // 6. Duplicate webhook idempotency via PaymentService.handleWebhook
  process.env.STRIPE_SECRET_KEY = "sk_test_mock_key";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_mock_secret";
  const dupEvtId = `evt_dup_audit_${Date.now()}`;
  // Ensure sandbox webhook can record an eventId or test Stripe duplicate check
  await prisma.payment.update({
    where: { id: stripePendingTx.id },
    data: { webhookEventId: dupEvtId },
  });
  const whBodyDup = JSON.stringify({
    id: dupEvtId,
    object: "event",
    type: "checkout.session.completed",
    data: { object: { id: stripePendingTx.gatewayOrderId, metadata: { bookingId: booking.id } } },
  });
  const whSigDup = stripeSdk.webhooks.generateTestHeaderString({
    payload: whBodyDup,
    secret: process.env.STRIPE_WEBHOOK_SECRET!,
  });
  const dupRes = await PaymentService.handleWebhook(
    "stripe",
    whBodyDup,
    new Headers({ "stripe-signature": whSigDup })
  );
  assert.equal(dupRes.duplicate, true);
  pass("Duplicate webhook eventId detected & skipped idempotently");

  // 7. Currency compatibility validation (prevent GBP checkout on Razorpay domestic INR)
  assert.deepEqual(rzpGw.getSupportedCurrencies(), ["INR"]);
  assert.ok(stripeGw.getSupportedCurrencies().includes("GBP"));
  process.env.PAYMENT_GATEWAY = "razorpay";
  process.env.RAZORPAY_KEY_ID = "rzp_test_mock_id";
  process.env.RAZORPAY_KEY_SECRET = "rzp_test_mock_secret";
  process.env.DEFAULT_CURRENCY = "GBP";
  await assert.rejects(
    async () =>
      PaymentService.initiateCheckout((await prisma.booking.create({ data: { bookingNumber: `TS-GBP-${Date.now().toString().slice(-5)}`, serviceId: svc.id, customerId: custId, providerId: svc.providerId, status: "PAY_TO_CONFIRM", paymentStatus: "UNPAID", currency: "GBP", startDate: new Date(Date.now() + 28 * 86_400_000), timeSlot: "17:00", totalPrice: 120, platformFee: 12, providerEarnings: 108 } })).id, {
        id: custId,
        email: "qa-customer-1@crescent.local",
        name: "QA Customer 1",
      }),
    (err: unknown) => (err as { status?: number })?.status === 400
  );
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;
  process.env.PAYMENT_GATEWAY = "stripe";
  pass("Currency mismatch (GBP on domestic INR Razorpay) blocked with 400");

  // 8. Complete 7-step E2E lifecycle: Book -> Pay -> Provider sees -> Commission -> Refund -> Admin sees history
  const prov = await login("qa-provider-a@crescent.local");
  const adm = await login("qa-admin@crescent.local");
  let e2eD = new Date(Date.now() + (60 + Math.floor(Math.random() * 20)) * 86_400_000);
  while (e2eD.getUTCDay() === 0 || e2eD.getUTCDay() === 6) {
    e2eD = new Date(e2eD.getTime() + 86_400_000);
  }
  const e2eSlotDate = e2eD.toISOString().slice(0, 10);
  const e2eBook = await fetch(`${BASE}/api/bookings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cust.cookie },
    body: JSON.stringify({ serviceId: svc.id, startDate: e2eSlotDate, timeSlot: "16:00", servicePinCode: "400001" }),
  });
  const e2eBookJson = await e2eBook.json();
  assert.equal(e2eBook.status, 201);
  const e2eBookingId = e2eBookJson.booking.id;

  const e2ePay = await fetch(`${BASE}/api/payments/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cust.cookie },
    body: JSON.stringify({ bookingId: e2eBookingId }),
  });
  assert.equal(e2ePay.status, 200);

  const provBookings = await fetch(`${BASE}/api/bookings?scope=provider`, {
    headers: { Cookie: prov.cookie },
  });
  const provList = (await provBookings.json()).bookings || [];
  const seenByProv = provList.find((b: { id: string; paymentStatus: string }) => b.id === e2eBookingId);
  assert.ok(seenByProv && seenByProv.paymentStatus === "PAID");

  const expectedGross = Number(svc.price);
  const expectedFee = Number(((expectedGross * 10) / 100).toFixed(2));
  const expectedNet = Number((expectedGross - expectedFee).toFixed(2));
  const e2eComm = await prisma.commission.findUnique({ where: { bookingId: e2eBookingId } });
  assert.equal(Number(e2eComm?.feeAmount), expectedFee);
  assert.equal(Number(e2eComm?.netAmount), expectedNet);

  const refCreate = await fetch(`${BASE}/api/admin/refunds`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: adm.cookie },
    body: JSON.stringify({
      bookingId: e2eBookingId,
      userId: custId,
      amount: expectedGross,
      reason: "E2E 7-step lifecycle refund",
    }),
  });
  const refId = (await refCreate.json()).refund.id;
  const refProc = await fetch(`${BASE}/api/admin/refunds`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: adm.cookie },
    body: JSON.stringify({ id: refId, status: "PROCESSED", creditToWallet: true }),
  });
  assert.equal(refProc.status, 200);

  const admTx = await fetch(`${BASE}/api/admin/finance?view=transactions`, {
    headers: { Cookie: adm.cookie },
  });
  const txList = (await admTx.json()).payments || [];
  const refundedTx = txList.find(
    (p: { booking: { bookingNumber: string }; status: string }) =>
      p.booking?.bookingNumber === e2eBookJson.booking.bookingNumber && p.status === "REFUNDED"
  );
  assert.ok(refundedTx, "Admin transaction history reflects REFUNDED status");
  pass("Complete 7-step lifecycle: Book -> Pay -> Provider -> Commission -> Refund -> Admin History");

  // Cleanup audit test bookings
  const cleanupIds = [booking.id, raceBooking.id, e2eBookingId];
  await prisma.refundRequest.deleteMany({ where: { bookingId: { in: cleanupIds } } });
  await prisma.payment.deleteMany({ where: { bookingId: { in: cleanupIds } } });
  await prisma.commission.deleteMany({ where: { bookingId: { in: cleanupIds } } });
  await prisma.booking.deleteMany({ where: { id: { in: cleanupIds } } });

  console.log(`\nPAYMENT AUDIT SUMMARY: ${passed} passed, 0 failed.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
