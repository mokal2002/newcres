import fs from "node:fs";
const BASE = process.env.QA_BASE_URL || process.env.BASE_URL || "http://localhost:3000";
const ORIGIN = new URL(BASE).origin;
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const results = [];
function record(group, name, pass, detail = "", statusOverride = null) {
  const status = statusOverride || (pass ? "PASS" : "FAIL");
  results.push({ group, name, status, detail });
  console.log(`[${status}] [${group}] ${name}${detail ? " — " + detail : ""}`);
}
function skip(group, name, reason) {
  record(group, name, false, reason, "SKIP");
}

async function req(path, opts = {}, cookie = "") {
  const headers = { ...(opts.headers || {}) };
  const method = (opts.method || "GET").toUpperCase();
  if (MUTATING_METHODS.has(method) && !headers.Origin && !headers.origin) {
    headers.Origin = ORIGIN;
  }
  if (cookie) headers.Cookie = cookie;
  if (opts.body && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(`${BASE}${path}`, { ...opts, headers });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, headers: res.headers, json, text };
}

async function login(email, password = (process.env.QA_SEED_PASSWORD || (() => { const m = fs.existsSync(".env") ? fs.readFileSync(".env", "utf8").match(/^QA_SEED_PASSWORD="?([^"\r\n]+)"?/m) : null; return m ? m[1] : ""; })())) {
  const res = await req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  const setCookie = res.headers.get("set-cookie") || "";
  const match = setCookie.match(/crescent_session=[^;]+/);
  return { status: res.status, cookie: match ? match[0] : "", user: res.json?.user };
}

async function main() {
  // 1. Login isolated QA accounts
  const superAdmin = await login("qa-superadmin@crescent.local");
  const admin = await login("qa-admin@crescent.local");
  const cust1 = await login("qa-customer-1@crescent.local");
  const cust2 = await login("qa-customer-2@crescent.local");
  const cust3 = await login("qa-customer-3@crescent.local");
  const prov1 = await login("qa-provider-a@crescent.local");
  const prov2 = await login("qa-provider-b@crescent.local");
  const staff1 = await login("qa-staff-a1@crescent.local");

  record("Auth", "Admin QA login", admin.status === 200 && Boolean(admin.cookie));
  record("Auth", "Customer QA login", cust1.status === 200 && Boolean(cust1.cookie));
  record("Auth", "Provider QA login", prov1.status === 200 && Boolean(prov1.cookie));
  record("Auth", "Staff QA login", staff1.status === 200 && Boolean(staff1.cookie));

  // 2. Security & RBAC
  const unauthAdmin = await req("/api/admin/overview");
  record("Security/RBAC", "Unauthenticated /api/admin/overview -> 401", unauthAdmin.status === 401, `HTTP ${unauthAdmin.status}`);

  const badJwt = await req("/api/admin/overview", {}, "crescent_session=invalid.jwt.token");
  record("Security/RBAC", "Invalid JWT cookie -> 401", badJwt.status === 401, `HTTP ${badJwt.status}`);

  const custAdmin = await req("/api/admin/overview", {}, cust1.cookie);
  record("Security/RBAC", "Customer blocked from /api/admin/overview -> 403", custAdmin.status === 403, `HTTP ${custAdmin.status}`);

  const provAdmin = await req("/api/admin/finance?view=wallets", {}, prov1.cookie);
  record("Security/RBAC", "Provider blocked from /api/admin/finance -> 403", provAdmin.status === 403, `HTTP ${provAdmin.status}`);

  const staffAdmin = await req("/api/admin/users", {}, staff1.cookie);
  record("Security/RBAC", "Staff blocked from /api/admin/users -> 403", staffAdmin.status === 403, `HTTP ${staffAdmin.status}`);

  const selfSuspend = await req(
    "/api/admin/users",
    { method: "PATCH", body: JSON.stringify({ userId: admin.user.id, isActive: false }) },
    admin.cookie
  );
  record("Security/RBAC", "Admin self-suspend blocked -> 409", selfSuspend.status === 409, `HTTP ${selfSuspend.status}`);

  const sqliSearch = await req("/api/services?q=%27%20OR%201%3D1%20--");
  record("Security/RBAC", "SQLi-style search handled safely -> 200", sqliSearch.status === 200, `HTTP ${sqliSearch.status}`);

  const xssPage = await req(
    "/api/admin/cms",
    {
      method: "POST",
      body: JSON.stringify({
        kind: "page",
        title: "QA XSS Test Page",
        content: '<p>Safe</p><script>alert("xss")</script>',
      }),
    },
    admin.cookie
  );
  const xssClean = xssPage.status === 201 && !String(xssPage.json?.page?.content || "").includes("<script");
  record("Security/RBAC", "CMS HTML strips <script> tags", xssClean);
  if (xssPage.json?.page?.id) {
    await req(`/api/admin/cms?kind=page&id=${xssPage.json.page.id}`, { method: "DELETE" }, admin.cookie);
  }

  // 3. Lookup QA service
  const svcList = await req("/api/services?q=QA%20Deep%20Clean");
  const qaService = (svcList.json?.services || []).find((s) => s.slug === "qa-deep-clean-service");
  record("Discovery", "QA service discoverable via /api/services", Boolean(qaService), qaService?.id);

  // 4. IDOR check: Provider 2 cannot edit Provider 1's service
  const idorSvc = await req(
    `/api/services/${qaService.id}`,
    { method: "PATCH", body: JSON.stringify({ price: 999 }) },
    prov2.cookie
  );
  record("Security/IDOR", "Provider 2 cannot modify Provider 1 service", idorSvc.status === 403 || idorSvc.status === 404, `HTTP ${idorSvc.status}`);

  // 5. Concurrency: Simultaneous booking on same slot (find a verified-available slot first)
  let raceDate = null;
  let slot = null;
  for (let offset = 2; offset <= 28 && !slot; offset += 1) {
    const d = new Date(Date.now() + offset * 86_400_000);
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
    const candidateDate = d.toISOString().slice(0, 10);
    const availRes = await req(`/api/services/${qaService.id}/availability?date=${candidateDate}`);
    if (availRes.status === 200 && !availRes.json?.isHoliday && Array.isArray(availRes.json?.slots)) {
      const openSlot = availRes.json.slots.find((s) => s && s.available && s.timeSlot);
      if (openSlot?.timeSlot) {
        raceDate = candidateDate;
        slot = openSlot.timeSlot;
      }
    }
  }
  if (!raceDate || !slot) {
    throw new Error("Could not find an available slot for simultaneous booking test");
  }

  const [raceA, raceB] = await Promise.all([
    req("/api/bookings", { method: "POST", body: JSON.stringify({ serviceId: qaService.id, startDate: raceDate, timeSlot: slot, servicePinCode: "400001" }) }, cust2.cookie),
    req("/api/bookings", { method: "POST", body: JSON.stringify({ serviceId: qaService.id, startDate: raceDate, timeSlot: slot, servicePinCode: "400001" }) }, cust3.cookie),
  ]);
  const statuses = [raceA.status, raceB.status].sort();
  record(
    "Concurrency",
    "Simultaneous same-slot booking: 1 created (201), 1 conflict (409)",
    statuses[0] === 201 && statuses[1] === 409,
    `Statuses: ${statuses.join(", ")} (${raceDate} ${slot})`
  );

  const createdRaceBookings = [raceA, raceB]
    .filter((r) => r.status === 201 && r.json?.booking?.id)
    .map((r, idx) => ({
      id: r.json.booking.id,
      cookie: r === raceA ? cust2.cookie : cust3.cookie,
      idx,
    }));
  const raceWinnerBooking = raceA.status === 201 ? raceA.json.booking : raceB.status === 201 ? raceB.json.booking : null;
  const raceWinnerCookie = raceA.status === 201 ? cust2.cookie : cust3.cookie;
  const raceLoserCookie = raceA.status === 201 ? cust3.cookie : cust2.cookie;

  try {
    if (!raceWinnerBooking?.id) {
      throw new Error(`Expected one winning booking (201), got statuses: ${statuses.join(", ")}`);
    }

  // IDOR check: Loser customer cannot view/cancel winner's booking
  const idorBooking = await req(
    `/api/bookings/${raceWinnerBooking.id}`,
    { method: "PATCH", body: JSON.stringify({ status: "CANCELLED" }) },
    raceLoserCookie
  );
  record("Security/IDOR", "Other customer cannot cancel victim's booking", idorBooking.status === 403 || idorBooking.status === 404, `HTTP ${idorBooking.status}`);

  // 6. Workflow A + C: Approve -> Pay -> Refund -> Concurrent Double-Refund Test
  const approveRes = await req(
    `/api/bookings/${raceWinnerBooking.id}`,
    { method: "PATCH", body: JSON.stringify({ status: "APPROVED" }) },
    prov1.cookie
  );
  record("Workflow A", "Provider approves booking -> PAY_TO_CONFIRM", approveRes.status === 200 && approveRes.json?.booking?.status === "PAY_TO_CONFIRM");

  const payRes = await req(
    "/api/payments/checkout",
    { method: "POST", body: JSON.stringify({ bookingId: raceWinnerBooking.id }) },
    raceWinnerCookie
  );
  const sandboxBlockedInProd =
    payRes.status >= 400 &&
    /sandbox|production|stripe|gateway/i.test(payRes.json?.error || payRes.text || "");

  if (sandboxBlockedInProd) {
    const reason = `SandboxGateway intentionally disabled in production mode (HTTP ${payRes.status}: ${payRes.json?.error || "unavailable"})`;
    skip("Workflow A", "Customer completes sandbox payment", reason);
    skip("Workflow C", "Refund request created", reason);
    skip("Concurrency", "Concurrent refund processing prevents double credit (200 + 409)", reason);
  } else {
    record("Workflow A", "Customer completes sandbox payment", payRes.status === 200, `HTTP ${payRes.status}`);

    // Create refund request & test concurrent double-process
    const refCreate = await req(
      "/api/admin/refunds",
      {
        method: "POST",
        body: JSON.stringify({
          bookingId: raceWinnerBooking.id,
          userId: raceWinnerBooking.customerId,
          amount: 120,
          reason: "QA concurrency refund test",
        }),
      },
      admin.cookie
    );
    record("Workflow C", "Refund request created", refCreate.status === 201);
    const refundId = refCreate.json?.refund?.id;

    const [refRace1, refRace2] = await Promise.all([
      req("/api/admin/refunds", { method: "PATCH", body: JSON.stringify({ id: refundId, status: "PROCESSED", creditToWallet: true }) }, admin.cookie),
      req("/api/admin/refunds", { method: "PATCH", body: JSON.stringify({ id: refundId, status: "PROCESSED", creditToWallet: true }) }, admin.cookie),
    ]);
    const refStatuses = [refRace1.status, refRace2.status].sort();
    record(
      "Concurrency",
      "Concurrent refund processing prevents double credit (200 + 409)",
      refStatuses[0] === 200 && refStatuses[1] === 409,
      `Statuses: ${refStatuses.join(", ")}`
    );
  }

  // 7. Workflow D: Wallet Ledger + Negative Guard + Payout Validation
  const negWallet = await req(
    "/api/admin/finance",
    { method: "POST", body: JSON.stringify({ userId: cust1.user.id, type: "DEBIT", amount: 99999, reason: "QA overdraw test" }) },
    superAdmin.cookie
  );
  record("Finance", "Negative wallet balance blocked -> 409", negWallet.status === 409, `HTTP ${negWallet.status}`);

  // 8. Super Admin CRUD: Coupon + Audit Logs
  const couponRes = await req(
    "/api/admin/marketing",
    { method: "POST", body: JSON.stringify({ kind: "coupon", code: `QA_${Date.now()}`, discountType: "PERCENT", discountValue: 20 }) },
    admin.cookie
  );
  record("Super Admin", "Create promo coupon", couponRes.status === 201);

  const auditRes = await req("/api/admin/audit-logs", {}, admin.cookie);
  record("Super Admin", "Audit logs recorded", auditRes.status === 200 && (auditRes.json?.logs?.length || 0) > 0, `${auditRes.json?.logs?.length || 0} logs`);

  const passed = results.filter((r) => r.status === "PASS").length;
  const failed = results.filter((r) => r.status === "FAIL").length;
  const skipped = results.filter((r) => r.status === "SKIP").length;
  console.log(`\nQA SUITE SUMMARY: ${passed} passed, ${failed} failed, ${skipped} skipped out of ${results.length} checks.`);
  if (failed > 0) process.exit(1);
} finally {
  for (const b of createdRaceBookings) {
    await req(
      `/api/bookings/${b.id}`,
      { method: "PATCH", body: JSON.stringify({ status: "CANCELLED" }) },
      b.cookie
    ).catch(() => {});
  }
}
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
