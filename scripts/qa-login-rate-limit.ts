import assert from "node:assert/strict";
import {
  checkRateLimit,
  clearRateLimitStore,
  getClientIp,
  getClientIpFromHeaders,
  getLoginBucketForTesting,
  getRateLimitKeysForTesting,
  getRateLimitStoreSize,
  hashRateLimitIdentifier,
  LOGIN_ACCOUNT_LIMIT,
  LOGIN_IP_LIMIT,
  LOGIN_MAX_DELAY_MS,
  LOGIN_WINDOW_MS,
  reserveLoginAttempt,
} from "../src/lib/rate-limit";
import { validateProductionStartupEnv } from "../src/lib/env";

function pass(msg: string) {
  console.log(`PASS: ${msg}`);
}

async function runUnitTests() {
  const origTrust = process.env.TRUST_PROXY_HEADERS;
  const origNodeEnv = process.env.NODE_ENV;
  const origNextPhase = process.env.NEXT_PHASE;

  try {
    // 1. Trusted vs untrusted proxy IP extraction
    process.env.TRUST_PROXY_HEADERS = "false";
    const untrustedReq = new Request("http://localhost/api/test", {
      headers: { "x-forwarded-for": "203.0.113.99", "x-real-ip": "203.0.113.98" },
    });
    assert.equal(getClientIp(untrustedReq), null);
    assert.equal(getClientIpFromHeaders(untrustedReq.headers), null);

    process.env.TRUST_PROXY_HEADERS = "true";
    const xffReq = new Request("http://localhost/api/test", {
      headers: { "x-forwarded-for": "198.51.100.1, 203.0.113.50" },
    });
    assert.equal(getClientIp(xffReq), "203.0.113.50");
    const realIpReq = new Request("http://localhost/api/test", {
      headers: { "x-real-ip": "203.0.113.77", "x-forwarded-for": "198.51.100.1" },
    });
    assert.equal(getClientIp(realIpReq), "203.0.113.77");
    pass("Unit 1: Trusted and untrusted proxy header IP extraction");

    // 2. Progressive bounded delay & 15m expiry (no permanent lockout)
    clearRateLimitStore();
    const t0 = 1_700_000_000_000;
    const delays: number[] = [];
    for (let i = 1; i <= LOGIN_ACCOUNT_LIMIT; i++) {
      const r = reserveLoginAttempt({
        email: "unit-a@crescent.local",
        ip: "198.51.100.1",
        now: t0,
      });
      assert.equal(r.allowed, true);
      delays.push(r.delayMs);
      r.recordFailure();
    }
    assert.deepEqual(delays, [0, 0, 500, 1000, LOGIN_MAX_DELAY_MS]);
    assert.equal(
      reserveLoginAttempt({
        email: "unit-a@crescent.local",
        ip: "198.51.100.1",
        now: t0 + 1000,
      }).allowed,
      false
    );
    assert.equal(
      reserveLoginAttempt({
        email: "unit-a@crescent.local",
        ip: "198.51.100.1",
        now: t0 + LOGIN_WINDOW_MS + 1,
      }).allowed,
      true
    );
    pass("Unit 2: Progressive bounded delays and 15m window expiry");

    // 2b. Separate failures & pending; success clears failures & its own pending slot while leaving other pending
    clearRateLimitStore();
    const rFail = reserveLoginAttempt({ email: "unit-sep@crescent.local", ip: "198.51.100.4", now: t0 });
    assert.equal(rFail.allowed, true);
    rFail.recordFailure();
    let snap = getLoginBucketForTesting("unit-sep@crescent.local", "198.51.100.4");
    assert.deepEqual(
      { failures: snap.acct?.failures, pending: snap.acct?.pending },
      { failures: 1, pending: 0 }
    );

    const p1 = reserveLoginAttempt({ email: "unit-sep@crescent.local", ip: "198.51.100.4", now: t0 + 10 });
    const p2 = reserveLoginAttempt({ email: "unit-sep@crescent.local", ip: "198.51.100.4", now: t0 + 20 });
    const p3 = reserveLoginAttempt({ email: "unit-sep@crescent.local", ip: "198.51.100.4", now: t0 + 30 });
    const p4 = reserveLoginAttempt({ email: "unit-sep@crescent.local", ip: "198.51.100.4", now: t0 + 40 });
    assert.ok(p1.allowed && p2.allowed && p3.allowed && p4.allowed);
    snap = getLoginBucketForTesting("unit-sep@crescent.local", "198.51.100.4");
    assert.deepEqual(
      { failures: snap.acct?.failures, pending: snap.acct?.pending },
      { failures: 1, pending: 4 }
    );
    // Sum = 5 >= LOGIN_ACCOUNT_LIMIT => 6th attempt blocked
    assert.equal(
      reserveLoginAttempt({ email: "unit-sep@crescent.local", ip: "198.51.100.4", now: t0 + 50 }).allowed,
      false
    );
    // p1 succeeds: clears failures (1 -> 0) and releases p1's pending (4 -> 3), leaving p2,p3,p4 pending
    p1.commitSuccess();
    snap = getLoginBucketForTesting("unit-sep@crescent.local", "198.51.100.4");
    assert.deepEqual(
      { failures: snap.acct?.failures, pending: snap.acct?.pending },
      { failures: 0, pending: 3 }
    );
    assert.deepEqual(
      { failures: snap.ip?.failures, pending: snap.ip?.pending },
      { failures: 1, pending: 3 }
    );
    // Cleanup p2,p3,p4
    p2.release();
    p3.release();
    p4.release();
    pass("Unit 2b: Separate failures & pending, sum check, and success preserving other pending");

    // 2c. Expired-window request must not mutate a newer window
    clearRateLimitStore();
    const oldWin1 = reserveLoginAttempt({ email: "unit-exp@crescent.local", ip: "198.51.100.5", now: t0 });
    const oldWin2 = reserveLoginAttempt({ email: "unit-exp@crescent.local", ip: "198.51.100.5", now: t0 + 10 });
    const oldWin3 = reserveLoginAttempt({ email: "unit-exp@crescent.local", ip: "198.51.100.5", now: t0 + 20 });
    const tNew = t0 + LOGIN_WINDOW_MS + 100;
    const newWin = reserveLoginAttempt({ email: "unit-exp@crescent.local", ip: "198.51.100.5", now: tNew });
    assert.equal(newWin.allowed, true);
    newWin.recordFailure();
    // Settle all 3 old-window requests after new window started
    oldWin1.recordFailure();
    oldWin2.commitSuccess();
    oldWin3.release();
    const afterExpiredSettle = getLoginBucketForTesting("unit-exp@crescent.local", "198.51.100.5");
    assert.deepEqual(
      { failures: afterExpiredSettle.acct?.failures, pending: afterExpiredSettle.acct?.pending },
      { failures: 1, pending: 0 }
    );
    assert.deepEqual(
      { failures: afterExpiredSettle.ip?.failures, pending: afterExpiredSettle.ip?.pending },
      { failures: 1, pending: 0 }
    );
    pass("Unit 2c: Expired-window requests cannot mutate newer window");

    // 2d. Blocked IP does not create new account buckets for new emails
    clearRateLimitStore();
    const blockedIp = "198.51.100.6";
    for (let i = 1; i <= LOGIN_IP_LIMIT; i++) {
      const r = reserveLoginAttempt({
        email: `block-seed-${i}@crescent.local`,
        ip: blockedIp,
        now: t0 + i,
      });
      assert.equal(r.allowed, true);
      r.recordFailure();
    }
    const sizeAfterBlock = getRateLimitStoreSize();
    for (let i = 1; i <= 50; i++) {
      const blockedReq = reserveLoginAttempt({
        email: `new-spray-email-${i}@crescent.local`,
        ip: blockedIp,
        now: t0 + 100 + i,
      });
      assert.equal(blockedReq.allowed, false);
    }
    assert.equal(
      getRateLimitStoreSize(),
      sizeAfterBlock,
      "Blocked requests from an already-limited IP must not grow the store"
    );
    pass("Unit 2d: Blocked IP does not create new account buckets");

    // 3. Server error slot release
    clearRateLimitStore();
    const errResv = reserveLoginAttempt({
      email: "unit-err@crescent.local",
      ip: "198.51.100.2",
      now: t0,
    });
    assert.equal(errResv.allowed, true);
    assert.equal(getRateLimitKeysForTesting().length, 2);
    errResv.release();
    assert.equal(getRateLimitKeysForTesting().length, 0);
    pass("Unit 3: Server error releases both account and IP slots");

    // 4. HMAC-SHA256 privacy & normalization
    clearRateLimitStore();
    reserveLoginAttempt({ email: "  User.Name@Example.COM ", ip: "198.51.100.3", now: t0 });
    assert.ok(
      getRateLimitKeysForTesting().every((k) => !k.toLowerCase().includes("user.name@example.com"))
    );
    assert.equal(
      hashRateLimitIdentifier("  User.Name@Example.COM "),
      hashRateLimitIdentifier("user.name@example.com")
    );
    pass("Unit 4: HMAC-SHA256 privacy and email normalization");

    // 5. Startup validation
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.NEXT_PHASE = "phase-production-build";
    process.env.TRUST_PROXY_HEADERS = "false";
    validateProductionStartupEnv();

    delete process.env.NEXT_PHASE;
    assert.throws(() => validateProductionStartupEnv(), /TRUST_PROXY_HEADERS/);
    process.env.TRUST_PROXY_HEADERS = "true";
    validateProductionStartupEnv();
    pass("Unit 5: Production startup validation");

    checkRateLimit("unit-prune-check", 5, 10, t0);
  } finally {
    process.env.TRUST_PROXY_HEADERS = origTrust;
    (process.env as Record<string, string | undefined>).NODE_ENV = origNodeEnv;
    if (origNextPhase === undefined) {
      delete process.env.NEXT_PHASE;
    } else {
      process.env.NEXT_PHASE = origNextPhase;
    }
  }
}

async function runHttpTests(mode: "prod" | "dev" | "staging", baseUrl: string) {
  const origin = new URL(baseUrl).origin;
  const userA = process.env.QA_USER_A || "qa-customer-1@crescent.local";
  const userB = process.env.QA_USER_B || "qa-provider-a@crescent.local";
  const validPass = process.env.QA_SEED_PASSWORD;
  assert.ok(validPass, "QA_SEED_PASSWORD must be set for HTTP rate-limit tests");
  const wrongPass = "WrongPassword!999";

  async function postLogin(email: string, password: string, headers: Record<string, string> = {}) {
    return fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin, ...headers },
      body: JSON.stringify({ email, password }),
    });
  }

  if (mode === "prod") {
    // A. Account + IP: failures 1-5 => 401, 6th => 429; User B on same IP => 200
    const ip1 = { "x-real-ip": "198.51.100.10" };
    for (let i = 1; i <= LOGIN_ACCOUNT_LIMIT; i++) {
      const r = await postLogin(userA, wrongPass, ip1);
      assert.equal(r.status, 401, `Expected 401 on failure ${i}, got ${r.status}`);
    }
    const r6 = await postLogin(userA, wrongPass, ip1);
    assert.equal(r6.status, 429, "6th failure must return 429");
    assert.ok(Number(r6.headers.get("Retry-After")) > 0, "429 must set Retry-After");

    const userBSameIp = await postLogin(userB, validPass, ip1);
    assert.equal(userBSameIp.status, 200, "User B on same IP must succeed");
    pass("HTTP Prod A: Account+IP isolation (1-5 => 401, 6th => 429)");

    // B. Same account from IP2 succeeds
    const userADiffIp = await postLogin(userA, validPass, { "x-real-ip": "198.51.100.11" });
    assert.equal(userADiffIp.status, 200, "User A from IP2 must succeed");
    pass("HTTP Prod B: Same account isolated across IPs");

    // C. IP-wide: failures 1-25 => 401, 26th => 429
    const ip3 = { "x-real-ip": "198.51.100.20" };
    for (let i = 1; i <= LOGIN_IP_LIMIT; i++) {
      const r = await postLogin(`spray-${i}@crescent.local`, wrongPass, ip3);
      assert.equal(r.status, 401, `Expected 401 on IP failure ${i}, got ${r.status}`);
    }
    const r26 = await postLogin("spray-26@crescent.local", wrongPass, ip3);
    assert.equal(r26.status, 429, "26th IP-wide failure must return 429");
    pass("HTTP Prod C: IP-wide spray limit (1-25 => 401, 26th => 429)");

    // D. Requirement 7: after 24 failures and 1 success, next failure => 401, one after => 429
    const ip4 = { "x-real-ip": "198.51.100.30" };
    for (let i = 1; i <= 24; i++) {
      const r = await postLogin(`t7-${i}@crescent.local`, wrongPass, ip4);
      assert.equal(r.status, 401);
    }
    const okBetween = await postLogin(userA, validPass, ip4);
    assert.equal(okBetween.status, 200, "Valid login after 24 failures must succeed");
    const f25 = await postLogin("t7-25@crescent.local", wrongPass, ip4);
    assert.equal(f25.status, 401, "Failure after 24 failures + 1 success must return 401");
    const f26 = await postLogin("t7-26@crescent.local", wrongPass, ip4);
    assert.equal(f26.status, 429, "Next failure must return 429");
    pass("HTTP Prod D: 24 failures + 1 success => 401 then 429");

    // E. Requirement 8: >25 successful logins from one IP are all allowed
    const ip5 = { "x-real-ip": "198.51.100.40" };
    for (let i = 1; i <= 30; i++) {
      const r = await postLogin(userA, validPass, ip5);
      assert.equal(r.status, 200, `Successful login #${i} must succeed`);
    }
    pass("HTTP Prod E: 30 successful logins from one IP all allowed");

    // F. Reset account bucket on success (4 failures -> 1 success -> 5 failures allowed -> 6th 429)
    const ip6 = { "x-real-ip": "198.51.100.50" };
    for (let i = 1; i <= 4; i++) {
      assert.equal((await postLogin(userA, wrongPass, ip6)).status, 401);
    }
    assert.equal((await postLogin(userA, validPass, ip6)).status, 200);
    for (let i = 1; i <= 5; i++) {
      assert.equal((await postLogin(userA, wrongPass, ip6)).status, 401);
    }
    assert.equal((await postLogin(userA, wrongPass, ip6)).status, 429);
    pass("HTTP Prod F: Account bucket reset on success");

    // G. Concurrent 10 wrong-password requests => 5x 401, 5x 429
    const ip7 = { "x-real-ip": "198.51.100.60" };
    const conc = await Promise.all(
      Array.from({ length: 10 }, () => postLogin(userA, wrongPass, ip7))
    );
    const statuses = conc.map((r) => r.status);
    assert.equal(statuses.filter((s) => s === 401).length, 5);
    assert.equal(statuses.filter((s) => s === 429).length, 5);
    pass("HTTP Prod G: Concurrency protection (5x 401, 5x 429)");

    // H. Unknown IP in production rejects login & other IP routes with 403
    const unknownLogin = await postLogin(userA, validPass, {
      "x-real-ip": "   ",
      "x-forwarded-for": "   ",
    });
    assert.equal(unknownLogin.status, 403, "Unknown IP in production must reject login (403)");
    const unknownContact = await fetch(`${baseUrl}/api/contact`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-real-ip": "   ",
        "x-forwarded-for": "   ",
      },
      body: JSON.stringify({
        name: "Test User",
        email: userA,
        message: "Testing unknown IP rejection in production.",
      }),
    });
    assert.equal(unknownContact.status, 403, "Unknown IP in production must reject contact (403)");
    pass("HTTP Prod H: Unknown IP in production rejected (403)");

    // I. Loose per-IP limit on ALL requests (100/min) before request.json()
    const ip8 = { "x-real-ip": "198.51.100.70" };
    for (let i = 1; i <= 100; i++) {
      const r: Response = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: origin, ...ip8 },
        body: "{}",
      });
      assert.equal(r.status, 400, `Request #${i} under 100/min should reach validation (400)`);
    }
    const req101 = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin, ...ip8 },
      body: "{}",
    });
    assert.equal(req101.status, 429, "101st request from same IP in 1m must return 429");
    assert.ok(Number(req101.headers.get("Retry-After")) > 0);
    pass("HTTP Prod I: Loose per-IP limit on all requests (100/min => 400, 101st => 429)");
  } else {
    // Dev mode (TRUST_PROXY_HEADERS=false): unknown IP skips per-IP limits (both 100/min and 25/15m)
    for (let i = 1; i <= 105; i++) {
      const r: Response = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: origin },
        body: "{}",
      });
      assert.equal(r.status, 400, `Dev unknown IP must skip loose per-IP limit (attempt ${i})`);
    }
    for (let i = 1; i <= 27; i++) {
      const r = await postLogin(`dev-spray-${i}@crescent.local`, wrongPass, {
        "x-forwarded-for": "198.51.100.99",
      });
      assert.equal(r.status, 401, `Dev mode must skip shared per-IP bucket (attempt ${i})`);
    }
    for (let i = 1; i <= 5; i++) {
      assert.equal((await postLogin(userA, wrongPass)).status, 401);
    }
    assert.equal((await postLogin(userA, wrongPass)).status, 429);
    assert.equal((await postLogin(userB, validPass)).status, 200);

    // PUT /api/auth/forgot-password per-token in dev mode
    for (let i = 1; i <= 5; i++) {
      const r: Response = await fetch(`${baseUrl}/api/auth/forgot-password`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Origin: origin },
        body: JSON.stringify({ token: "dev-token-alpha-12345", password: validPass }),
      });
      assert.equal(r.status, 400);
    }
    const tok429 = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ token: "dev-token-alpha-12345", password: validPass }),
    });
    assert.equal(tok429.status, 429);
    const diffTok = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ token: "dev-token-beta-67890", password: validPass }),
    });
    assert.equal(diffTok.status, 400);
    pass("HTTP Dev: Unknown IP skips per-IP bucket & uses per-account/token limits");
  }
}

async function runStagingNginxTests(baseUrl: string) {
  const origin = new URL(baseUrl).origin;
  const userB = process.env.QA_USER_B || "qa-customer-2@crescent.local";
  const userC = process.env.QA_USER_C || "qa-customer-3@crescent.local";
  const validPass = process.env.QA_SEED_PASSWORD;
  assert.ok(validPass, "QA_SEED_PASSWORD must be set for staging rate-limit tests");
  const wrongPass = "WrongPassword!999";

  async function postLogin(email: string, password: string, headers: Record<string, string> = {}) {
    return fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin, ...headers },
      body: JSON.stringify({ email, password }),
    });
  }

  // 1. Spoofed forwarded headers are overwritten by Nginx (login still succeeds using real client IP)
  const spoofAttempt = await postLogin(userB, validPass, {
    "x-real-ip": "198.51.100.251",
    "x-forwarded-for": "198.51.100.250",
  });
  assert.equal(spoofAttempt.status, 200, "Staging login through Nginx must succeed");
  pass("HTTP Staging 1: Login through Nginx succeeds with spoofed headers ignored/overwritten");

  // 2. Per-account isolation on the actual shared staging client IP (using synthetic email)
  const isolatedEmail = `staging-rl-${Date.now()}@crescent.local`;
  for (let i = 1; i <= LOGIN_ACCOUNT_LIMIT; i++) {
    const r = await postLogin(isolatedEmail, wrongPass);
    assert.equal(r.status, 401, `Expected 401 on failure ${i}, got ${r.status}`);
  }
  const blocked = await postLogin(isolatedEmail, wrongPass);
  assert.equal(blocked.status, 429, "6th failure for isolated account must return 429");
  assert.ok(Number(blocked.headers.get("Retry-After")) > 0, "429 must include Retry-After");

  const otherUserSameIp = await postLogin(userB, validPass);
  assert.equal(
    otherUserSameIp.status,
    200,
    "Another user from the same Nginx client IP must not be blocked"
  );
  pass("HTTP Staging 2: Account+IP isolation through Nginx (1-5 => 401, 6th => 429, User B => 200)");

  // 3. Valid login resets account failure counter
  assert.equal((await postLogin(userC, wrongPass)).status, 401);
  assert.equal((await postLogin(userC, wrongPass)).status, 401);
  assert.equal((await postLogin(userC, validPass)).status, 200);
  assert.equal((await postLogin(userC, wrongPass)).status, 401);
  assert.equal((await postLogin(userC, wrongPass)).status, 401);
  assert.equal((await postLogin(userC, validPass)).status, 200);
  pass("HTTP Staging 3: Successful login resets account failure counter through Nginx");

  console.log(
    "NOTE: Multi-IP isolation & 25-failure/100-req-min IP saturation are not triggered against shared staging Nginx IP to avoid locking out subsequent staging QA; verified in --mode=unit and --mode=prod."
  );
}

async function main() {
  const modeArg = process.argv.find((a) => a.startsWith("--mode="))?.split("=")[1];
  const baseUrl = process.env.QA_BASE_URL || process.env.BASE_URL || "http://localhost:3000";

  if (!modeArg || modeArg === "unit") {
    await runUnitTests();
  }
  if (modeArg === "prod" || modeArg === "dev") {
    await runHttpTests(modeArg, baseUrl);
  }
  if (modeArg === "staging") {
    await runStagingNginxTests(baseUrl);
  }
  console.log("\nLOGIN RATE-LIMITING QA SUMMARY: All requested checks passed.");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("QA login rate-limit error:", err);
    process.exit(1);
  });
