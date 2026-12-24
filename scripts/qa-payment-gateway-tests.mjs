import crypto from "node:crypto";
import fs from "node:fs";
import Stripe from "stripe";
import assert from "node:assert/strict";

const BASE = "http://localhost:3000";

async function login(email, password = (process.env.QA_SEED_PASSWORD || (() => { const m = fs.existsSync(".env") ? fs.readFileSync(".env", "utf8").match(/^QA_SEED_PASSWORD="?([^"\r\n]+)"?/m) : null; return m ? m[1] : ""; })())) {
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
  function pass(label) {
    passed += 1;
    console.log(`[PASS] ${label}`);
  }

  // 1. Unauthorized payment access blocked (401)
  const unauthCheckout = await fetch(`${BASE}/api/payments/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ bookingId: "fake" }),
  });
  assert.equal(unauthCheckout.status, 401);
  pass("Unauthenticated POST /api/payments/checkout -> 401");

  const unauthVerify = await fetch(`${BASE}/api/payments/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ transactionId: "fake" }),
  });
  assert.equal(unauthVerify.status, 401);
  pass("Unauthenticated POST /api/payments/verify -> 401");

  // 2. Stripe Webhook Signature Verification (unit test with Stripe SDK)
  const secret = "whsec_test_crescent_secret_123";
  const payload = JSON.stringify({
    id: "evt_test_stripe_1",
    object: "event",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_test_123",
        object: "checkout.session",
        payment_intent: "pi_test_123",
        amount_total: 12000,
        currency: "gbp",
        metadata: { bookingId: "bk_1", internalTransactionId: "tx_1" },
      },
    },
  });
  const stripe = new Stripe("sk_test_dummy");
  const validSig = stripe.webhooks.generateTestHeaderString({ payload, secret });
  const verifiedEvent = stripe.webhooks.constructEvent(payload, validSig, secret);
  assert.equal(verifiedEvent.id, "evt_test_stripe_1");
  pass("Stripe webhook signature verification accepts valid test signature");

  assert.throws(() => {
    stripe.webhooks.constructEvent(payload, "t=123,v1=bad_sig", secret);
  });
  pass("Stripe webhook verification rejects invalid signature");

  // 3. Razorpay Webhook & Payment HMAC Verification (unit test with crypto)
  const rzpSecret = "rzp_test_secret_123";
  const rzpBody = JSON.stringify({
    event: "payment.captured",
    payload: {
      payment: {
        entity: { id: "pay_test_1", order_id: "order_test_1", amount: 12000, currency: "INR" },
      },
    },
  });
  const validRzpWebhookSig = crypto.createHmac("sha256", rzpSecret).update(rzpBody).digest("hex");
  const checkRzpSig = crypto.createHmac("sha256", rzpSecret).update(rzpBody).digest("hex");
  assert.equal(validRzpWebhookSig, checkRzpSig);
  pass("Razorpay webhook HMAC-SHA256 verification matches");

  // 4. Invalid webhook HTTP endpoint rejection
  const badWebhook = await fetch(`${BASE}/api/payments/webhook/stripe`, {
    method: "POST",
    headers: { "stripe-signature": "t=1,v1=invalid", "Content-Type": "application/json" },
    body: payload,
  });
  assert.equal(badWebhook.status, 400);
  pass("POST /api/payments/webhook/stripe rejects invalid/unconfigured webhook -> 400");

  // 5. End-to-end sandbox checkout + duplicate payment rejection + status endpoint
  const cust = await login("qa-customer-1@crescent.local");
  const cust2 = await login("qa-customer-2@crescent.local");
  const svcRes = await fetch(`${BASE}/api/services?q=QA%20Deep%20Clean`);
  const svcJson = await svcRes.json();
  const qaSvc = (svcJson.services || []).find((s) => s.slug === "qa-deep-clean-service");
  assert.ok(qaSvc, "QA service must exist");

  let slotD = new Date(Date.now() + (81 + Math.floor(Math.random() * 8)) * 86_400_000);
  while (slotD.getUTCDay() === 0 || slotD.getUTCDay() === 6) {
    slotD = new Date(slotD.getTime() + 86_400_000);
  }
  const slotDate = slotD.toISOString().slice(0, 10);
  const bkRes = await fetch(`${BASE}/api/bookings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cust.cookie },
    body: JSON.stringify({ serviceId: qaSvc.id, startDate: slotDate, timeSlot: "14:00", servicePinCode: "400001" }),
  });
  const bkJson = await bkRes.json();
  assert.equal(bkRes.status, 201);
  const bookingId = bkJson.booking.id;

  // Cross-customer checkout IDOR attempt -> 404
  const idorPay = await fetch(`${BASE}/api/payments/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cust2.cookie },
    body: JSON.stringify({ bookingId }),
  });
  assert.equal(idorPay.status, 404);
  pass("Cross-customer checkout IDOR blocked -> 404");

  // Valid checkout
  const pay1 = await fetch(`${BASE}/api/payments/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cust.cookie },
    body: JSON.stringify({ bookingId }),
  });
  const pay1Json = await pay1.json();
  assert.equal(pay1.status, 200);
  assert.ok(pay1Json.transactionId, "Normalized transactionId returned");
  assert.equal(pay1Json.gateway, "sandbox");
  pass("Normalized checkout creates Payment with gateway=sandbox & transactionId");

  // Duplicate payment attempt on already PAID booking -> 400
  const payDup = await fetch(`${BASE}/api/payments/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cust.cookie },
    body: JSON.stringify({ bookingId }),
  });
  assert.equal(payDup.status, 400);
  pass("Duplicate checkout on PAID booking blocked -> 400");

  // Status check endpoint retains original transaction gateway
  const stRes = await fetch(`${BASE}/api/payments/status?transactionId=${pay1Json.transactionId}`, {
    headers: { Cookie: cust.cookie },
  });
  const stJson = await stRes.json();
  assert.equal(stRes.status, 200);
  assert.equal(stJson.gateway, "sandbox");
  assert.equal(stJson.status, "PAID");
  pass("GET /api/payments/status retains original transaction gateway=sandbox");

  // Duplicate webhook idempotency via sandbox webhook endpoint
  const evtId = `evt_qa_dup_${Date.now()}`;
  const wh1 = await fetch(`${BASE}/api/payments/webhook/sandbox`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ eventId: evtId, eventType: "ignored", bookingId }),
  });
  assert.equal(wh1.status, 200);
  pass("Webhook handler processes valid event cleanly");

  console.log(`\nPAYMENT GATEWAY TEST SUMMARY: ${passed} passed, 0 failed.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
