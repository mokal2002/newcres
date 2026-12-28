import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { getApiInternalBaseUrl, getSsrSessionUser, ssrApiGet } from "../src/lib/ssr-api";

async function main() {
  // 1. Base URL resolution & trailing-slash normalization
  const prevUrl = process.env.API_INTERNAL_URL;
  process.env.API_INTERNAL_URL = "http://api-internal:4000///";
  assert.equal(getApiInternalBaseUrl(), "http://api-internal:4000");
  if (prevUrl === undefined) delete process.env.API_INTERNAL_URL;
  else process.env.API_INTERNAL_URL = prevUrl;

  // 2. ssrApiGet always sets cache: "no-store" and forwards Cookie only when supplied
  let capturedInit: RequestInit | undefined;
  let capturedUrl = "";
  const okFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(url);
    capturedInit = init;
    return new Response(JSON.stringify({ user: { id: "u1", role: "ADMIN" } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;

  const user = await getSsrSessionUser({
    cookieHeader: "crescent_session=test-jwt",
    fetchImpl: okFetch,
  });
  assert.equal(user?.id, "u1");
  assert.equal(capturedInit?.cache, "no-store");
  assert.equal((capturedInit?.headers as Record<string, string>)?.Cookie, "crescent_session=test-jwt");
  assert.ok(capturedUrl.endsWith("/api/v1/auth/me"));

  // 3. 401/403/404 and network errors handled safely
  const errFetch = (async () =>
    new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 })) as typeof fetch;
  const errRes = await ssrApiGet("/admin/services/123", {
    cookieHeader: "crescent_session=cust",
    fetchImpl: errFetch,
  });
  assert.equal(errRes.ok, false);
  assert.equal(errRes.status, 403);
  assert.equal(errRes.error, "Forbidden");

  const netFetch = (async () => {
    throw new Error("ECONNREFUSED");
  }) as typeof fetch;
  const netRes = await ssrApiGet("/public/home", { fetchImpl: netFetch });
  assert.equal(netRes.ok, false);
  assert.equal(netRes.status, 503);

  // 4. Static audit: zero @/lib/prisma or @/lib/auth imports in src/app/** outside src/app/api/**
  const appRoot = path.resolve("src/app");
  const violations: string[] = [];
  function walk(dir: string) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (full === path.join(appRoot, "api")) continue;
        walk(full);
      } else if (/\.(ts|tsx)$/.test(ent.name)) {
        const content = fs.readFileSync(full, "utf8");
        if (/@\/lib\/prisma|@\/lib\/auth|from\s+["']@prisma\/client["']/.test(content)) {
          violations.push(path.relative(process.cwd(), full));
        }
      }
    }
  }
  walk(appRoot);
  assert.deepEqual(violations, [], `Found forbidden DB/legacy-auth imports in SSR app: ${violations.join(", ")}`);

  console.log("[PASS] Phase 4B SSR API client & static separation audit passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
