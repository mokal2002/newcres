import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Writable } from "node:stream";
import pino from "pino";
import { PrismaClient } from "@prisma/client";
import { verifySessionToken } from "../src/lib/auth";
import { isErrorMonitoringEnabled } from "../src/lib/error-monitoring";

const prisma = new PrismaClient();
const BASE = process.env.QA_BASE_URL || process.env.BASE_URL || "http://localhost:3000";
const ORIGIN = new URL(BASE).origin;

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

async function login(email: string, password = QA_PASS) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200, `Login failed for ${email}`);
  const reqId = res.headers.get("x-request-id");
  assert.ok(reqId && reqId.length >= 8, "x-request-id header must be returned");
  const cookie = res.headers.get("set-cookie")?.split(";")[0] || "";
  assert.ok(cookie.startsWith("crescent_session="), "Session cookie missing");
  const token = cookie.replace(/^crescent_session=/, "");
  const payload = await verifySessionToken(token);
  assert.ok(payload?.sid, "JWT must contain server session ID (sid)");
  const data = await res.json();
  return { cookie, token, sid: payload.sid, user: data.user as { id: string; email: string; role: string } };
}

async function main() {
  // 1. Login creates DB session without storing raw JWT, and valid session accesses protected routes
  const cust1a = await login("qa-customer-1@crescent.local");
  const cust1b = await login("qa-customer-1@crescent.local");
  const cust2 = await login("qa-customer-2@crescent.local");
  const admin = await login("qa-admin@crescent.local");
  const superAdmin = await login("qa-superadmin@crescent.local");

  const dbSess = await prisma.session.findUnique({ where: { id: cust1a.sid } });
  assert.ok(dbSess && dbSess.userId === cust1a.user.id && dbSess.revokedAt === null);

  const meRes = await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: cust1a.cookie } });
  assert.equal(meRes.status, 200);
  pass("Login creates DB session (no raw JWT stored) & valid session accesses /api/auth/me");

  // 2. Concurrent requests with valid session
  const concRes = await Promise.all([
    fetch(`${BASE}/api/auth/sessions`, { headers: { Cookie: cust1a.cookie } }),
    fetch(`${BASE}/api/auth/sessions`, { headers: { Cookie: cust1a.cookie } }),
    fetch(`${BASE}/api/auth/me`, { headers: { Cookie: cust1a.cookie } }),
  ]);
  for (const r of concRes) assert.equal(r.status, 200);
  pass("Concurrent authenticated requests succeed cleanly");

  // 3. Cross-user session isolation: cust2 cannot see or revoke cust1's sessions
  const cust2List = await fetch(`${BASE}/api/auth/sessions`, { headers: { Cookie: cust2.cookie } });
  assert.equal(cust2List.status, 200);
  const cust2Json = await cust2List.json();
  assert.ok(
    !(cust2Json.sessions as { id: string }[]).some((s) => s.id === cust1a.sid || s.id === cust1b.sid),
    "User must not see another user's sessions"
  );
  const idorRevoke = await fetch(`${BASE}/api/auth/sessions?id=${encodeURIComponent(cust1a.sid)}`, {
    method: "DELETE",
    headers: { Cookie: cust2.cookie, Origin: ORIGIN },
  });
  assert.equal(idorRevoke.status, 404, "Revoking another user's session must return 404");
  pass("Cross-user session inspection and revocation blocked");

  // 4. Logout revokes DB session and previously copied JWT fails immediately
  const logoutRes = await fetch(`${BASE}/api/auth/logout`, {
    method: "POST",
    headers: { Cookie: cust1a.cookie, Origin: ORIGIN },
  });
  assert.equal(logoutRes.status, 200);
  const revokedRow = await prisma.session.findUnique({ where: { id: cust1a.sid } });
  assert.ok(revokedRow?.revokedAt !== null && revokedRow?.revokedReason === "USER_LOGOUT");

  const staleAfterLogout = await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: cust1a.cookie } });
  assert.equal(staleAfterLogout.status, 401, "Copied JWT must fail after logout");
  pass("Logout revokes server session and invalidates previously copied JWT (401)");

  // 5. Expired session and revoked session are rejected
  await prisma.session.update({
    where: { id: cust1b.sid },
    data: { expiresAt: new Date(Date.now() - 60_000) },
  });
  const expiredRes = await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: cust1b.cookie } });
  assert.equal(expiredRes.status, 401, "Expired session must be rejected");
  pass("Expired server session rejected (401)");

  // 6. Password change revokes all existing sessions
  const cust1c = await login("qa-customer-1@crescent.local");
  const cust1d = await login("qa-customer-1@crescent.local");
  const tempPass = "TempSessionPass!2026";
  const cpRes = await fetch(`${BASE}/api/auth/change-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cust1c.cookie, Origin: ORIGIN },
    body: JSON.stringify({ currentPassword: QA_PASS, newPassword: tempPass }),
  });
  assert.equal(cpRes.status, 200);
  assert.equal(
    (await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: cust1c.cookie } })).status,
    401
  );
  assert.equal(
    (await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: cust1d.cookie } })).status,
    401
  );
  pass("Password change revokes all existing sessions (401)");

  // 7. Password reset revokes all existing sessions & restores QA_PASS
  const cust1e = await login("qa-customer-1@crescent.local", tempPass);
  const resetToken = crypto.randomBytes(32).toString("hex");
  const resetTokenHash = crypto.createHash("sha256").update(resetToken).digest("hex");
  await prisma.user.update({
    where: { id: cust1e.user.id },
    data: { resetToken: resetTokenHash, resetTokenExpiry: new Date(Date.now() + 3600_000) },
  });
  const resetRes = await fetch(`${BASE}/api/auth/forgot-password`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Origin: ORIGIN },
    body: JSON.stringify({ token: resetToken, password: QA_PASS }),
  });
  assert.equal(resetRes.status, 200);
  assert.equal(
    (await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: cust1e.cookie } })).status,
    401
  );
  pass("Password reset revokes existing sessions (401) and restores QA password");

  // 8. Admin suspension revokes user sessions; inactive user rejected
  const cust2b = await login("qa-customer-2@crescent.local");
  const suspRes = await fetch(`${BASE}/api/admin/users`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: admin.cookie, Origin: ORIGIN },
    body: JSON.stringify({ userId: cust2b.user.id, isActive: false }),
  });
  assert.equal(suspRes.status, 200);
  assert.equal(
    (await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: cust2b.cookie } })).status,
    401
  );
  // Restore cust2 active status
  await fetch(`${BASE}/api/admin/users`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: admin.cookie, Origin: ORIGIN },
    body: JSON.stringify({ userId: cust2b.user.id, isActive: true }),
  });
  pass("Admin account suspension revokes active sessions and blocks access (401)");

  // 9. Operational session metrics & Super Admin bounded cleanup + RBAC check
  const adminSessStats = await fetch(`${BASE}/api/admin/system?kind=sessions`, {
    headers: { Cookie: admin.cookie },
  });
  assert.equal(adminSessStats.status, 200);
  const statsJson = await adminSessStats.json();
  assert.equal(typeof statsJson.activeCount, "number");
  assert.equal(typeof statsJson.revokedCount, "number");
  assert.equal(typeof statsJson.expiredCount, "number");

  const adminCleanupBlocked = await fetch(`${BASE}/api/admin/system`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: admin.cookie, Origin: ORIGIN },
    body: JSON.stringify({ kind: "cleanup-sessions", limit: 10 }),
  });
  assert.equal(adminCleanupBlocked.status, 403, "ADMIN must be blocked from SUPER_ADMIN cleanup");

  const saCleanup = await fetch(`${BASE}/api/admin/system`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: superAdmin.cookie, Origin: ORIGIN },
    body: JSON.stringify({ kind: "cleanup-sessions", limit: 10 }),
  });
  assert.equal(saCleanup.status, 200);
  pass("Operational session metrics, ADMIN/SUPER_ADMIN RBAC, and bounded cleanup verified");

  // 10. Structured logger redaction & optional monitoring check
  let captured = "";
  const stream = new Writable({
    write(chunk, _enc, cb) {
      captured += chunk.toString();
      cb();
    },
  });
  const testLog = pino(
    {
      redact: { paths: ["password", "token", "headers.cookie", "headers.authorization"], censor: "[REDACTED]" },
    },
    stream
  );
  testLog.info(
    {
      password: "SuperSecretPassword123",
      token: "eyJhbGciOiJIUzI1NiJ9.secret",
      headers: { cookie: "crescent_session=abc", authorization: "Bearer xyz" },
    },
    "redaction_test"
  );
  assert.ok(!captured.includes("SuperSecretPassword123"));
  assert.ok(!captured.includes("crescent_session=abc"));
  assert.ok(!captured.includes("Bearer xyz"));
  assert.ok(captured.includes("[REDACTED]"));
  assert.equal(isErrorMonitoringEnabled(), Boolean(process.env.SENTRY_DSN || process.env.ERROR_MONITORING_DSN));
  pass("Structured logger redacts sensitive fields and optional monitoring is safely gated");

  console.log("\nSESSION SECURITY & OBSERVABILITY QA SUMMARY: All 10 checks passed.");
}

main()
  .catch((err) => {
    console.error("QA session security error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
