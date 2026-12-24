import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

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

async function login(email: string) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: QA_PASS }),
  });
  assert.equal(res.status, 200, `Login failed for ${email}`);
  const cookie = res.headers.get("set-cookie")?.split(";")[0] || "";
  const data = await res.json();
  return { cookie, user: data.user as { id: string; email: string; role: string } };
}

async function uploadBlob(cookie: string, bytes: Uint8Array, filename: string, mimeType: string, folder = "services") {
  const form = new FormData();
  form.append("folder", folder);
  form.append("file", new Blob([Buffer.from(bytes)], { type: mimeType }), filename);
  return fetch(`${BASE}/api/upload`, {
    method: "POST",
    headers: { Cookie: cookie },
    body: form,
  });
}

async function main() {
  const createdFiles: string[] = [];

  try {
    // 1. Verify composite indexes exist in PostgreSQL
    const indexes = await prisma.$queryRaw<{ indexname: string }[]>`
      SELECT indexname FROM pg_indexes WHERE tablename = 'Booking'
    `;
    const idxNames = new Set(indexes.map((i) => i.indexname));
    assert.ok(idxNames.has("Booking_serviceId_startDate_idx"), "Missing Booking_serviceId_startDate_idx");
    assert.ok(idxNames.has("Booking_staffId_startDate_idx"), "Missing Booking_staffId_startDate_idx");
    pass("Composite Booking indexes verified in PostgreSQL");

    const provA = await login("qa-provider-a@crescent.local");
    const provB = await login("qa-provider-b@crescent.local");
    const cust1 = await login("qa-customer-1@crescent.local");

    // 2. Legacy unpaginated GET /api/bookings compatibility
    const legacyRes = await fetch(`${BASE}/api/bookings?scope=provider`, { headers: { Cookie: provA.cookie } });
    assert.equal(legacyRes.status, 200);
    const legacyJson = await legacyRes.json();
    assert.ok(Array.isArray(legacyJson.bookings));
    assert.equal(legacyJson.pagination, undefined, "Legacy response must omit pagination when unrequested");
    pass("Legacy unpaginated GET /api/bookings preserved");

    // 3. Opt-in pagination + validation + cross-provider isolation
    const pagRes = await fetch(`${BASE}/api/bookings?scope=provider&page=1&pageSize=2`, {
      headers: { Cookie: provA.cookie },
    });
    assert.equal(pagRes.status, 200);
    const pagJson = await pagRes.json();
    assert.ok(pagJson.bookings.length <= 2);
    assert.equal(pagJson.pagination.page, 1);
    assert.equal(pagJson.pagination.pageSize, 2);
    assert.ok(pagJson.pagination.total >= pagJson.bookings.length);
    assert.ok(
      pagJson.bookings.every((b: { providerId: string }) => b.providerId === provA.user.id),
      "Provider A pagination must only include Provider A bookings"
    );

    const pagB = await (
      await fetch(`${BASE}/api/bookings?scope=provider&page=1&pageSize=5`, { headers: { Cookie: provB.cookie } })
    ).json();
    assert.ok(
      pagB.bookings.every((b: { providerId: string }) => b.providerId === provB.user.id),
      "Provider B pagination must only include Provider B bookings"
    );

    for (const badQuery of ["page=0", "page=-1", "pageSize=101", "pageSize=abc"]) {
      const badRes = await fetch(`${BASE}/api/bookings?${badQuery}`, { headers: { Cookie: cust1.cookie } });
      assert.equal(badRes.status, 400, `Expected 400 for ${badQuery}`);
    }
    pass("Opt-in pagination, validation (400), and cross-provider isolation verified");

    // 4. Spoofed / invalid file uploads rejected
    const htmlBytes = Buffer.from("<html><script>alert(1)</script></html>");
    const rHtmlAsPng = await uploadBlob(cust1.cookie, htmlBytes, "evil.png", "image/png");
    assert.equal(rHtmlAsPng.status, 400, "HTML claiming image/png must be rejected");

    const rTextAsPdf = await uploadBlob(cust1.cookie, Buffer.from("not a pdf document"), "doc.pdf", "application/pdf");
    assert.equal(rTextAsPdf.status, 400, "Non-PDF bytes with .pdf extension must be rejected");

    const rSvg = await uploadBlob(cust1.cookie, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), "icon.svg", "image/svg+xml");
    assert.equal(rSvg.status, 400, "SVG upload must be rejected");

    const rText = await uploadBlob(cust1.cookie, Buffer.from("plain text"), "note.txt", "text/plain");
    assert.equal(rText.status, 400, "Unsupported MIME must be rejected");

    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const rTraversal = await uploadBlob(cust1.cookie, validPng, "../../evil.png", "image/png", "../../public");
    assert.equal(rTraversal.status, 400, "Path traversal folder must be rejected");

    const bigBuf = new Uint8Array(6 * 1024 * 1024);
    bigBuf.set(validPng, 0);
    const rBig = await uploadBlob(cust1.cookie, bigBuf, "huge.png", "image/png");
    assert.equal(rBig.status, 400, "Oversized >5MB file must be rejected");
    pass("Spoofed MIME, fake PDF, SVG, unsupported MIME, traversal, and oversized uploads rejected (400)");

    // 5. Valid JPEG, PNG, WEBP, PDF accepted, stored outside public/, served with nosniff
    const validJpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const validWebp = Buffer.from([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
    const validPdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n");

    const samples = [
      { bytes: validJpg, name: "../../client-name.exe.jpg", mime: "image/jpeg", ext: ".jpg" },
      { bytes: validPng, name: "valid.png", mime: "image/png", ext: ".png" },
      { bytes: validWebp, name: "valid.webp", mime: "image/webp", ext: ".webp" },
      { bytes: validPdf, name: "verify.pdf", mime: "application/pdf", ext: ".pdf" },
    ];

    for (const s of samples) {
      const up = await uploadBlob(provA.cookie, s.bytes, s.name, s.mime, "verifications");
      assert.equal(up.status, 201, `Valid ${s.mime} upload failed`);
      const upJson = await up.json();
      assert.ok(upJson.file.url.startsWith("/api/uploads/verifications/"));
      assert.ok(upJson.file.filename.endsWith(s.ext));
      assert.ok(!upJson.file.filename.includes("client-name"), "Client filename must never be reused");
      createdFiles.push(path.join(process.cwd(), "storage", "uploads", "verifications", upJson.file.filename));
      createdFiles.push(path.join(process.cwd(), "storage", "uploads", "verifications", `${upJson.file.filename}.meta.json`));

      const unauthGet = await fetch(`${BASE}${upJson.file.url}`);
      assert.equal(unauthGet.status, 401, "Private verification document must require auth");

      const getRes = await fetch(`${BASE}${upJson.file.url}`, { headers: { Cookie: provA.cookie } });
      assert.equal(getRes.status, 200);
      assert.equal(getRes.headers.get("x-content-type-options"), "nosniff");
      assert.equal(getRes.headers.get("content-type"), s.mime);
    }
    pass("Valid JPEG, PNG, WEBP, PDF stored outside public/ & served with X-Content-Type-Options: nosniff");

    console.log("\nPHASE A QA SUMMARY: All 5 targeted test groups passed.");
  } finally {
    for (const fp of createdFiles) {
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
    }
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
