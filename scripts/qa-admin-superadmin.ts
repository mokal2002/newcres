import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const BASE = "http://localhost:3000";

async function login(email: string, password = (process.env.QA_SEED_PASSWORD || (() => { const fs = require("node:fs"); const m = fs.existsSync(".env") ? fs.readFileSync(".env", "utf8").match(/^QA_SEED_PASSWORD="?([^"\r\n]+)"?/m) : null; return m ? m[1] : ""; })())) {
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
  const pass = (msg: string) => {
    passed += 1;
    console.log(`[PASS] ${msg}`);
  };

  // 1. Login all 5 roles
  const cust = await login("qa-customer-1@crescent.local");
  const prov = await login("qa-provider-a@crescent.local");
  const staff = await login("qa-staff-a1@crescent.local");
  const admin = await login("qa-admin@crescent.local");
  const superAdmin = await login("qa-superadmin@crescent.local");

  assert.equal(cust.status, 200);
  assert.equal(prov.status, 200);
  assert.equal(staff.status, 200);
  assert.equal(admin.status, 200);
  assert.equal(superAdmin.status, 200);
  assert.equal(superAdmin.json.user.role, "SUPER_ADMIN");
  pass("All 5 roles (CUSTOMER, PROVIDER, STAFF, ADMIN, SUPER_ADMIN) login cleanly");

  // 2. Non-admin roles blocked from /api/admin/* and /admin pages
  for (const [label, cookie] of [
    ["CUSTOMER", cust.cookie],
    ["PROVIDER", prov.cookie],
    ["STAFF", staff.cookie],
  ] as const) {
    const rApi = await fetch(`${BASE}/api/admin/overview`, { headers: { Cookie: cookie } });
    assert.equal(rApi.status, 403, `${label} must get 403 on /api/admin/overview`);
    const rPage = await fetch(`${BASE}/admin`, { headers: { Cookie: cookie }, redirect: "manual" });
    assert.equal(rPage.status, 307, `${label} must be redirected from /admin`);
  }
  pass("CUSTOMER, PROVIDER, and STAFF blocked from /api/admin/* (403) and /admin UI (307)");

  // 3. ADMIN can read overview, roles, and manage bookings (including staff assignment)
  const ovRes = await fetch(`${BASE}/api/admin/overview?range=30d`, {
    headers: { Cookie: admin.cookie },
  });
  assert.equal(ovRes.status, 200);
  const ovJson = await ovRes.json();
  assert.ok(Array.isArray(ovJson.activitySeries));
  pass("ADMIN accesses /api/admin/overview with real DB metrics & activitySeries");

  // 4. ADMIN CANNOT perform SUPER_ADMIN-only operations (403)
  const adminRolePatch = await fetch(`${BASE}/api/admin/roles`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: admin.cookie },
    body: JSON.stringify({ role: "CUSTOMER", permissions: ["browse_services"] }),
  });
  assert.equal(adminRolePatch.status, 403, "ADMIN must get 403 on PATCH /api/admin/roles");

  const adminUserRolePatch = await fetch(`${BASE}/api/admin/users`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: admin.cookie },
    body: JSON.stringify({ userId: cust.json.user.id, role: "PROVIDER" }),
  });
  assert.equal(adminUserRolePatch.status, 403, "ADMIN must get 403 when changing user roles");

  const adminWalletPost = await fetch(`${BASE}/api/admin/finance`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: admin.cookie },
    body: JSON.stringify({
      userId: cust.json.user.id,
      type: "CREDIT",
      amount: 10,
      reason: "Unauthorized admin credit attempt",
    }),
  });
  assert.equal(adminWalletPost.status, 403, "ADMIN must get 403 on manual wallet adjustment");

  const adminCachePost = await fetch(`${BASE}/api/admin/system`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: admin.cookie },
    body: JSON.stringify({ kind: "revalidate" }),
  });
  assert.equal(adminCachePost.status, 403, "ADMIN must get 403 on cache revalidation");

  const adminPluginPatch = await fetch(`${BASE}/api/admin/system`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: admin.cookie },
    body: JSON.stringify({ kind: "plugin", key: "plugin_qa_test", enabled: true }),
  });
  assert.equal(adminPluginPatch.status, 403, "ADMIN must get 403 on plugin toggle");
  pass("ADMIN blocked (403) from all SUPER_ADMIN-only operations (roles, user role change, wallet adjust, cache, plugins)");

  // 5. SUPER_ADMIN succeeds on all privileged operations
  const saRolesGet = await fetch(`${BASE}/api/admin/roles`, { headers: { Cookie: superAdmin.cookie } });
  assert.equal(saRolesGet.status, 200);
  const rolesList = (await saRolesGet.json()).roles as { role: string; permissions: string[] }[];
  assert.ok(rolesList.some((r) => r.role === "SUPER_ADMIN"));

  const saCachePost = await fetch(`${BASE}/api/admin/system`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: superAdmin.cookie },
    body: JSON.stringify({ kind: "revalidate" }),
  });
  assert.equal(saCachePost.status, 200);

  const saWalletCredit = await fetch(`${BASE}/api/admin/finance`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: superAdmin.cookie },
    body: JSON.stringify({
      userId: prov.json.user.id,
      type: "CREDIT",
      amount: 15,
      reason: "QA Super Admin credit verification",
    }),
  });
  assert.equal(saWalletCredit.status, 201);
  // Revert credit cleanly
  const saWalletDebit = await fetch(`${BASE}/api/admin/finance`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: superAdmin.cookie },
    body: JSON.stringify({
      userId: prov.json.user.id,
      type: "DEBIT",
      amount: 15,
      reason: "QA Super Admin credit cleanup",
    }),
  });
  assert.equal(saWalletDebit.status, 201);
  pass("SUPER_ADMIN executes role matrix, cache revalidation, and ledger-backed wallet adjustment cleanly");

  // 6. Admin booking staff assignment + terminal guard
  const svc = await prisma.service.findUnique({ where: { slug: "qa-deep-clean-service" } });
  assert.ok(svc);
  const staffMember = await prisma.staffMember.findFirst({
    where: { email: "qa-staff-a1@crescent.local", providerId: prov.json.user.id },
  });
  assert.ok(staffMember);

  const slotDate = new Date(Date.now() + 55 * 86_400_000).toISOString().slice(0, 10);
  const bRes = await fetch(`${BASE}/api/bookings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cust.cookie },
    body: JSON.stringify({ serviceId: svc.id, startDate: slotDate, timeSlot: "11:00 AM", servicePinCode: "400001" }),
  });
  assert.equal(bRes.status, 201);
  const bookingId = (await bRes.json()).booking.id;

  const assignRes = await fetch(`${BASE}/api/admin/bookings`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: admin.cookie },
    body: JSON.stringify({ bookingId, staffId: staffMember.id }),
  });
  assert.equal(assignRes.status, 200);
  assert.equal((await assignRes.json()).booking.staffId, staffMember.id);

  // Cancel booking, then verify terminal guard blocks further admin PATCH
  const cancelRes = await fetch(`${BASE}/api/admin/bookings`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: admin.cookie },
    body: JSON.stringify({ bookingId, status: "CANCELLED", cancellationReason: "QA cleanup" }),
  });
  assert.equal(cancelRes.status, 200);

  const postTerminal = await fetch(`${BASE}/api/admin/bookings`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: admin.cookie },
    body: JSON.stringify({ bookingId, status: "PENDING" }),
  });
  assert.equal(postTerminal.status, 409, "Cancelled booking must be terminal");
  pass("Admin booking staff assignment (200) and terminal state lock (409) verified");

  // 7. Key Super Admin UI pages render HTTP 200 with SUPER_ADMIN cookie
  for (const route of [
    "/admin",
    "/admin/users",
    "/admin/roles",
    "/admin/bookings",
    "/admin/wallets",
    "/admin/reports",
    "/admin/pages",
    "/admin/website-settings",
    "/admin/audit-logs",
  ]) {
    const r = await fetch(`${BASE}${route}`, { headers: { Cookie: superAdmin.cookie }, redirect: "manual" });
    assert.equal(r.status, 200, `Expected HTTP 200 for ${route} as SUPER_ADMIN`);
  }
  pass("All sampled Super Admin UI routes return HTTP 200 for SUPER_ADMIN");

  // 8. Public registration cannot create ADMIN or SUPER_ADMIN
  for (const forbiddenRole of ["ADMIN", "SUPER_ADMIN"]) {
    const regRes = await fetch(`${BASE}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: `qa-evil-${forbiddenRole.toLowerCase()}@crescent.local`,
        password: "QaPassword123!",
        firstName: "Evil",
        lastName: "Actor",
        role: forbiddenRole,
      }),
    });
    assert.equal(regRes.status, 400, `Public registration must reject role=${forbiddenRole}`);
  }
  pass("Public registration rejects ADMIN and SUPER_ADMIN role escalation (400)");

  console.log(`\nALL ADMIN & SUPER ADMIN CHECKS PASSED (${passed}/${passed})`);
}

main()
  .catch((err) => {
    console.error("QA Admin/SuperAdmin error:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
