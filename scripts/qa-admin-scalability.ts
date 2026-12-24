import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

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
const pass = (msg: string) => console.log(`[PASS] ${msg}`);

async function login(email: string) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: QA_PASS }),
  });
  assert.equal(res.status, 200, `Login failed for ${email}`);
  const cookie = res.headers.get("set-cookie")?.split(";")[0] || "";
  return { cookie };
}

async function main() {
  const admin = await login("qa-admin@crescent.local");
  const cust = await login("qa-customer-1@crescent.local");
  const prov = await login("qa-provider-a@crescent.local");
  const staff = await login("qa-staff-a1@crescent.local");

  // 1. Admin users pagination & stable ordering
  const u1Res = await fetch(`${BASE}/api/admin/users?page=1&pageSize=2`, { headers: { Cookie: admin.cookie } });
  assert.equal(u1Res.status, 200);
  const u1 = await u1Res.json();
  assert.equal(u1.page, 1);
  assert.equal(u1.pageSize, 2);
  assert.ok(u1.total >= 4);
  assert.equal(u1.users.length, 2);

  const u2Res = await fetch(`${BASE}/api/admin/users?page=2&pageSize=2`, { headers: { Cookie: admin.cookie } });
  assert.equal(u2Res.status, 200);
  const u2 = await u2Res.json();
  assert.equal(u2.page, 2);
  const u1Ids = new Set((u1.users as { id: string }[]).map((u) => u.id));
  for (const row of u2.users as { id: string }[]) {
    assert.ok(!u1Ids.has(row.id), "Page 1 and Page 2 must not overlap");
  }
  pass("Admin users pagination & stable ordering verified");

  // 2. Provider filter + pagination
  const provRes = await fetch(`${BASE}/api/admin/users?role=PROVIDER&page=1&pageSize=5`, {
    headers: { Cookie: admin.cookie },
  });
  assert.equal(provRes.status, 200);
  const provJson = await provRes.json();
  assert.ok(provJson.users.length >= 1);
  assert.ok((provJson.users as { role: string }[]).every((u) => u.role === "PROVIDER"));
  pass("Admin provider filtering with pagination verified");

  // 3. Bookings pagination + search/empty results
  const bRes = await fetch(`${BASE}/api/admin/bookings?page=1&pageSize=2`, { headers: { Cookie: admin.cookie } });
  assert.equal(bRes.status, 200);
  const bJson = await bRes.json();
  assert.equal(bJson.page, 1);
  assert.equal(bJson.pageSize, 2);
  assert.ok(Array.isArray(bJson.bookings));

  const emptyRes = await fetch(`${BASE}/api/admin/bookings?q=__no_such_booking_xyz__&page=1&pageSize=20`, {
    headers: { Cookie: admin.cookie },
  });
  assert.equal(emptyRes.status, 200);
  const emptyJson = await emptyRes.json();
  assert.equal(emptyJson.bookings.length, 0);
  assert.equal(emptyJson.total, 0);
  assert.equal(emptyJson.totalPages, 1);
  pass("Admin bookings pagination & empty search handling verified");

  // 4. Financial records & reports pagination
  for (const url of [
    "/api/admin/finance?view=transactions&page=1&pageSize=5",
    "/api/admin/finance?view=wallets&page=1&pageSize=5",
    "/api/admin/finance?view=payouts&page=1&pageSize=5",
    "/api/admin/reports?type=refunds&page=1&pageSize=5",
    "/api/admin/reports?type=admin-earnings&page=1&pageSize=5",
    "/api/admin/audit-logs?page=1&pageSize=5",
  ]) {
    const r = await fetch(`${BASE}${url}`, { headers: { Cookie: admin.cookie } });
    assert.equal(r.status, 200, `Expected 200 for ${url}`);
    const j = await r.json();
    assert.equal(j.page, 1);
    assert.equal(j.pageSize, 5);
    assert.equal(typeof j.total, "number");
    assert.equal(typeof j.totalPages, "number");
  }
  pass("Admin finance, reports, and audit-log pagination verified");

  // 5. Maximum pageSize & invalid page/pageSize validation
  const maxOk = await fetch(`${BASE}/api/admin/users?page=1&pageSize=100`, { headers: { Cookie: admin.cookie } });
  assert.equal(maxOk.status, 200);
  for (const badUrl of [
    "/api/admin/users?page=0",
    "/api/admin/users?page=-1",
    "/api/admin/users?page=abc",
    "/api/admin/users?page=1&pageSize=0",
    "/api/admin/users?page=1&pageSize=101",
    "/api/admin/bookings?page=0",
    "/api/admin/audit-logs?pageSize=200",
  ]) {
    const badRes = await fetch(`${BASE}${badUrl}`, { headers: { Cookie: admin.cookie } });
    assert.equal(badRes.status, 400, `Expected 400 for ${badUrl}, got ${badRes.status}`);
  }
  pass("Max pageSize (100) and invalid page/pageSize rejection (400) verified");

  // 6. Cross-role isolation
  for (const nonAdmin of [cust, prov, staff]) {
    for (const ep of ["/api/admin/users", "/api/admin/bookings", "/api/admin/finance?view=transactions", "/api/admin/audit-logs"]) {
      const r = await fetch(`${BASE}${ep}`, { headers: { Cookie: nonAdmin.cookie } });
      assert.equal(r.status, 403, `Expected 403 on ${ep}`);
    }
  }
  pass("Cross-role isolation (403 for CUSTOMER, PROVIDER, STAFF) verified");

  // 7. Admin overview SQL aggregation & currency breakdown
  const ovRes = await fetch(`${BASE}/api/admin/overview?range=30d`, { headers: { Cookie: admin.cookie } });
  assert.equal(ovRes.status, 200);
  const ov = await ovRes.json();
  assert.equal(typeof ov.metrics.totalUsers, "number");
  assert.ok(Array.isArray(ov.metrics.revenueByCurrency));
  assert.ok(Array.isArray(ov.activitySeries));
  pass("Admin overview aggregated metrics, revenueByCurrency, and activitySeries verified");

  console.log("\nADMIN SCALABILITY & PAGINATION QA SUMMARY: All 7 checks passed.");
}

main().catch((err) => {
  console.error("QA admin scalability error:", err);
  process.exit(1);
});
