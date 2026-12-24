import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { unlink } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";
import {
  checkRateLimit,
  getClientIp,
  getRateLimitStoreSize,
  pruneRateLimitStore,
} from "../src/lib/rate-limit";

const prisma = new PrismaClient();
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

async function login(email: string, password = QA_PASS) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200, `Login failed for ${email}`);
  const cookie = res.headers.get("set-cookie")?.split(";")[0] || "";
  const data = await res.json();
  return { cookie, user: data.user as { id: string; email: string; role: string } };
}

async function main() {
  const createdFiles: string[] = [];

  try {
    const provA = await login("qa-provider-a@crescent.local");
    const provB = await login("qa-provider-b@crescent.local");
    const cust = await login("qa-customer-1@crescent.local");
    const staff = await login("qa-staff-a1@crescent.local");
    const admin = await login("qa-admin@crescent.local");
    const superAdmin = await login("qa-superadmin@crescent.local");

    // 1. Verification document upload & strict authorization
    const pdfBytes = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF", "utf8");
    const verForm = new FormData();
    verForm.append("folder", "verifications");
    verForm.append("file", new Blob([pdfBytes], { type: "application/pdf" }), "kyc.pdf");

    // Customer cannot upload to verifications
    const custUp = await fetch(`${BASE}/api/upload`, {
      method: "POST",
      headers: { Cookie: cust.cookie },
      body: verForm,
    });
    assert.equal(custUp.status, 403, "Customer must be blocked from verification folder upload");

    const verForm2 = new FormData();
    verForm2.append("folder", "verifications");
    verForm2.append("file", new Blob([pdfBytes], { type: "application/pdf" }), "kyc.pdf");
    const provUp = await fetch(`${BASE}/api/upload`, {
      method: "POST",
      headers: { Cookie: provA.cookie },
      body: verForm2,
    });
    assert.equal(provUp.status, 201);
    const { file: verFile } = (await provUp.json()) as { file: { url: string; filename: string } };
    createdFiles.push(path.join(process.cwd(), "storage", "uploads", "verifications", verFile.filename));
    createdFiles.push(path.join(process.cwd(), "storage", "uploads", "verifications", `${verFile.filename}.meta.json`));

    // Unauthenticated -> 401
    assert.equal((await fetch(`${BASE}${verFile.url}`)).status, 401);
    // Owner -> 200 with private, no-store
    const ownerGet = await fetch(`${BASE}${verFile.url}`, { headers: { Cookie: provA.cookie } });
    assert.equal(ownerGet.status, 200);
    assert.equal(ownerGet.headers.get("cache-control"), "private, no-store");
    assert.equal(ownerGet.headers.get("x-content-type-options"), "nosniff");
    assert.ok((ownerGet.headers.get("content-disposition") || "").includes("attachment"));
    // Admin & Super Admin -> 200
    assert.equal((await fetch(`${BASE}${verFile.url}`, { headers: { Cookie: admin.cookie } })).status, 200);
    assert.equal((await fetch(`${BASE}${verFile.url}`, { headers: { Cookie: superAdmin.cookie } })).status, 200);
    // Other provider, customer, staff -> 403
    assert.equal((await fetch(`${BASE}${verFile.url}`, { headers: { Cookie: provB.cookie } })).status, 403);
    assert.equal((await fetch(`${BASE}${verFile.url}`, { headers: { Cookie: cust.cookie } })).status, 403);
    assert.equal((await fetch(`${BASE}${verFile.url}`, { headers: { Cookie: staff.cookie } })).status, 403);
    pass("Verification document RBAC, owner/admin access, and private no-store headers verified");

    // 2. Path traversal rejected & public service image still accessible
    const travRes = await fetch(`${BASE}/api/uploads/verifications/..%2F..%2Fpackage.json`, {
      headers: { Cookie: admin.cookie },
    });
    assert.ok(travRes.status === 403 || travRes.status === 404);

    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);
    const svcForm = new FormData();
    svcForm.append("folder", "services");
    svcForm.append("file", new Blob([Buffer.from(pngBytes)], { type: "image/png" }), "svc.png");
    const svcUp = await fetch(`${BASE}/api/upload`, {
      method: "POST",
      headers: { Cookie: provA.cookie },
      body: svcForm,
    });
    assert.equal(svcUp.status, 201);
    const { file: svcFile } = (await svcUp.json()) as { file: { url: string; filename: string } };
    createdFiles.push(path.join(process.cwd(), "storage", "uploads", "services", svcFile.filename));
    const pubGet = await fetch(`${BASE}${svcFile.url}`);
    assert.equal(pubGet.status, 200, "Public service images must remain accessible without auth");
    pass("Path traversal rejected and public service images remain accessible");

    // 3. Password reset: SHA-256 token hashing, expiry, atomic one-time consumption & concurrent replay
    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
    await prisma.user.update({
      where: { id: cust.user.id },
      data: { resetToken: tokenHash, resetTokenExpiry: new Date(Date.now() - 10_000) },
    });
    const expReset = await fetch(`${BASE}/api/auth/forgot-password`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: rawToken, password: QA_PASS }),
    });
    assert.equal(expReset.status, 400, "Expired reset token must be rejected");

    await prisma.user.update({
      where: { id: cust.user.id },
      data: { resetToken: tokenHash, resetTokenExpiry: new Date(Date.now() + 600_000) },
    });
    const [r1, r2] = await Promise.all([
      fetch(`${BASE}/api/auth/forgot-password`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: rawToken, password: QA_PASS }),
      }),
      fetch(`${BASE}/api/auth/forgot-password`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: rawToken, password: QA_PASS }),
      }),
    ]);
    const resetStatuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(resetStatuses, [200, 400], `Expected [200, 400], got ${resetStatuses}`);
    const dbAfterReset = await prisma.user.findUnique({ where: { id: cust.user.id }, select: { resetToken: true } });
    assert.equal(dbAfterReset?.resetToken, null, "Reset token must be cleared after use");
    pass("Password reset expiry, hashed token lookup, and atomic one-time consumption verified");

    // 4. Password reset rate limiting (PUT /api/auth/forgot-password)
    let got429 = false;
    for (let i = 0; i < 12; i++) {
      const rr = await fetch(`${BASE}/api/auth/forgot-password`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: "invalid-token-attempt-12345", password: QA_PASS }),
      });
      if (rr.status === 429) {
        got429 = true;
        break;
      }
    }
    assert.ok(got429, "PUT /api/auth/forgot-password must enforce rate limiting (429)");
    pass("Password reset endpoint rate limiting (429) verified");

    // 5. Rate limiter expiry cleanup & trusted proxy IP extraction
    const origTrust = process.env.TRUST_PROXY_HEADERS;
    process.env.TRUST_PROXY_HEADERS = "false";
    const untrustedReq = new Request("http://localhost/api/test", {
      headers: { "x-forwarded-for": "203.0.113.99" },
    });
    assert.equal(getClientIp(untrustedReq), "direct-client");

    process.env.TRUST_PROXY_HEADERS = "true";
    const trustedReq = new Request("http://localhost/api/test", {
      headers: { "x-forwarded-for": "198.51.100.1, 203.0.113.50" },
    });
    assert.equal(getClientIp(trustedReq), "203.0.113.50");
    process.env.TRUST_PROXY_HEADERS = origTrust;

    checkRateLimit("qa-prune-test:1", 5, 10);
    const futureNow = Date.now() + 1000;
    const pruned = pruneRateLimitStore(futureNow);
    assert.ok(pruned >= 1 && getRateLimitStoreSize() >= 0);
    pass("Rate limiter expiry cleanup and trusted proxy header handling verified");

    console.log("\nPRODUCTION SECURITY HARDENING QA SUMMARY: All 5 checks passed.");
  } finally {
    for (const f of createdFiles) {
      await unlink(f).catch(() => {});
    }
  }
}

main()
  .catch((err) => {
    console.error("QA production security error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
