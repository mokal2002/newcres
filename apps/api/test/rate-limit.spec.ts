import {
  LOGIN_ACCOUNT_LIMIT,
  LOGIN_IP_LIMIT,
  LOGIN_WINDOW_MS,
  RateLimitService,
} from "../src/auth/rate-limit.service";

describe("RateLimitService", () => {
  let service: RateLimitService;

  beforeEach(() => {
    service = new RateLimitService();
  });

  it("enforces account+IP limit (5 failures allowed, 6th blocked) without growing store on blocked attempts", () => {
    const email = "user@crescent.local";
    const ip = "203.0.113.10";

    for (let i = 0; i < LOGIN_ACCOUNT_LIMIT; i++) {
      const r = service.reserveLoginAttempt({ email, ip });
      expect(r.allowed).toBe(true);
      r.recordFailure();
    }

    const blocked = service.reserveLoginAttempt({ email, ip });
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    const sizeBefore = service.getStoreSize();
    for (let i = 0; i < 10; i++) {
      const b = service.reserveLoginAttempt({ email, ip });
      expect(b.allowed).toBe(false);
    }
    expect(service.getStoreSize()).toBe(sizeBefore);
  });

  it("enforces IP-wide limit (25 failures allowed, 26th blocked) and preserves IP failures on commitSuccess", () => {
    const ip = "203.0.113.20";
    for (let i = 0; i < 24; i++) {
      const r = service.reserveLoginAttempt({
        email: `acct-${i}@crescent.local`,
        ip,
      });
      expect(r.allowed).toBe(true);
      r.recordFailure();
    }

    const ok = service.reserveLoginAttempt({
      email: "good@crescent.local",
      ip,
    });
    expect(ok.allowed).toBe(true);
    ok.commitSuccess();

    // 25th failure still allowed
    const f25 = service.reserveLoginAttempt({
      email: "acct-25@crescent.local",
      ip,
    });
    expect(f25.allowed).toBe(true);
    f25.recordFailure();

    // 26th blocked
    const sizeBefore = service.getStoreSize();
    const f26 = service.reserveLoginAttempt({
      email: "acct-26@crescent.local",
      ip,
    });
    expect(f26.allowed).toBe(false);
    expect(service.getStoreSize()).toBe(sizeBefore);
  });

  it("releases pending slots on unexpected server errors without recording failures", () => {
    const email = "err@crescent.local";
    const ip = "203.0.113.30";

    const r = service.reserveLoginAttempt({ email, ip });
    expect(r.allowed).toBe(true);
    r.release();

    const bucket = service.getLoginBucket(email, ip);
    expect(bucket.acct).toBeUndefined();
    expect(bucket.ip).toBeUndefined();
  });

  it("does not let an expired window settlement corrupt a new window", () => {
    const email = "window@crescent.local";
    const ip = "203.0.113.40";
    const t0 = 1_000_000;

    const oldAttempt = service.reserveLoginAttempt({ email, ip, now: t0 });
    expect(oldAttempt.allowed).toBe(true);

    const t1 = t0 + LOGIN_WINDOW_MS + 1000;
    const newAttempt = service.reserveLoginAttempt({ email, ip, now: t1 });
    expect(newAttempt.allowed).toBe(true);
    newAttempt.recordFailure();

    // Old attempt settles late; must not mutate new window's failure count
    oldAttempt.commitSuccess();
    const bucket = service.getLoginBucket(email, ip);
    expect(bucket.acct?.failures).toBe(1);
    expect(bucket.ip?.failures).toBe(1);
  });

  it("tracks pending + failures against limits", () => {
    const email = "pending@crescent.local";
    const ip = "203.0.113.50";
    const pending = [];

    for (let i = 0; i < LOGIN_ACCOUNT_LIMIT; i++) {
      const r = service.reserveLoginAttempt({ email, ip });
      expect(r.allowed).toBe(true);
      pending.push(r);
    }

    const blocked = service.reserveLoginAttempt({ email, ip });
    expect(blocked.allowed).toBe(false);

    pending[0].release();
    const allowedAfterRelease = service.reserveLoginAttempt({ email, ip });
    expect(allowedAfterRelease.allowed).toBe(true);
    allowedAfterRelease.release();
    for (let i = 1; i < pending.length; i++) {
      pending[i].release();
    }
  });

  it("extracts client IP only when TRUST_PROXY_HEADERS is true", () => {
    const prev = process.env.TRUST_PROXY_HEADERS;
    try {
      process.env.TRUST_PROXY_HEADERS = "false";
      expect(
        service.getClientIpFromHeaders({
          "x-real-ip": "198.51.100.1",
          "x-forwarded-for": "198.51.100.2",
        })
      ).toBeNull();

      process.env.TRUST_PROXY_HEADERS = "true";
      expect(
        service.getClientIpFromHeaders({
          "x-real-ip": "198.51.100.1",
          "x-forwarded-for": "198.51.100.2",
        })
      ).toBe("198.51.100.1");
      expect(
        service.getClientIpFromHeaders({
          "x-forwarded-for": "10.0.0.1, 198.51.100.9",
        })
      ).toBe("198.51.100.9");
    } finally {
      if (prev === undefined) {
        delete process.env.TRUST_PROXY_HEADERS;
      } else {
        process.env.TRUST_PROXY_HEADERS = prev;
      }
    }
  });
});
