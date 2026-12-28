import { Writable } from "node:stream";
import { loadApiEnv } from "../src/config/env";
import {
  createApiLoggerWithDestination,
  resolveRequestId,
  sanitizeLogPath,
} from "../src/common/logger";

describe("API env config, logging redaction & URL sanitization", () => {
  it("loads valid development defaults when DATABASE_URL is provided", () => {
    const env = loadApiEnv({
      NODE_ENV: "development",
      DATABASE_URL: "postgresql://user:pass@localhost:5433/crescent?schema=public",
    });
    expect(env.API_PORT).toBe(4000);
    expect(env.corsOrigins).toEqual(["http://localhost:3000"]);
    expect(env.enableSwagger).toBe(true);
    expect(env.LOG_LEVEL).toBe("info");
  });

  it("throws when DATABASE_URL is missing or API_PORT is invalid", () => {
    expect(() => loadApiEnv({ NODE_ENV: "test" })).toThrow(/DATABASE_URL/);
    expect(() =>
      loadApiEnv({
        NODE_ENV: "test",
        DATABASE_URL: "postgresql://user:pass@localhost:5433/crescent",
        API_PORT: "99999",
      })
    ).toThrow(/API_PORT/);
  });

  it("enforces AUTH_SECRET, TRUST_PROXY_HEADERS=true, valid CORS_ORIGIN, and disables Swagger in production", () => {
    const baseProd = {
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://user:pass@localhost:5433/crescent",
      AUTH_SECRET: "a-very-secure-production-secret-32-chars",
      TOTP_ENCRYPTION_KEY: "a-separate-totp-encryption-key-32-chars-min",
      TRUST_PROXY_HEADERS: "true",
      CORS_ORIGIN: "https://crescent.example.com,https://admin.crescent.example.com",
    };

    const valid = loadApiEnv(baseProd);
    expect(valid.enableSwagger).toBe(false);
    expect(valid.trustProxyHeaders).toBe(true);
    expect(valid.corsOrigins).toEqual([
      "https://crescent.example.com",
      "https://admin.crescent.example.com",
    ]);

    expect(() => loadApiEnv({ ...baseProd, AUTH_SECRET: "short" })).toThrow(/AUTH_SECRET/);
    expect(() => loadApiEnv({ ...baseProd, TOTP_ENCRYPTION_KEY: "short" })).toThrow(
      /TOTP_ENCRYPTION_KEY/
    );
    expect(() =>
      loadApiEnv({ ...baseProd, TOTP_ENCRYPTION_KEY: baseProd.AUTH_SECRET })
    ).toThrow(/must not reuse AUTH_SECRET/);
    expect(() => loadApiEnv({ ...baseProd, TRUST_PROXY_HEADERS: "false" })).toThrow(
      /TRUST_PROXY_HEADERS/
    );
    expect(() => loadApiEnv({ ...baseProd, CORS_ORIGIN: "" })).toThrow(/CORS_ORIGIN/);
    expect(() => loadApiEnv({ ...baseProd, CORS_ORIGIN: "*" })).toThrow(/wildcard/);
    expect(() => loadApiEnv({ ...baseProd, CORS_ORIGIN: "not-a-url" })).toThrow(
      /Invalid CORS_ORIGIN/
    );
  });

  it("preserves valid incoming x-request-id and replaces invalid ones", () => {
    expect(resolveRequestId("req-abc-12345678")).toBe("req-abc-12345678");
    const generated = resolveRequestId("bad id!");
    expect(generated).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it("strips query parameters and fragments from logged URLs", () => {
    expect(sanitizeLogPath("/api/v1/auth/reset?token=secret123#frag")).toBe(
      "/api/v1/auth/reset"
    );
    expect(sanitizeLogPath("/api/v1/health")).toBe("/api/v1/health");
    expect(sanitizeLogPath("")).toBe("/");
  });

  it("redacts nested passwords, tokens, OTPs, payment secrets, SMTP pass, cookies, and auth headers", () => {
    const chunks: string[] = [];
    const dest = new Writable({
      write(chunk, _enc, cb) {
        chunks.push(chunk.toString());
        cb();
      },
    });
    const log = createApiLoggerWithDestination(dest, "security-test");
    log.info(
      {
        payload: {
          password: "plain-password",
          resetToken: "raw-reset-token",
          verificationToken: "raw-verify-token",
          otp: "123456",
          secret: "totp-secret",
        },
        stripeSecretKey: "sk_live_secret",
        razorpayKeySecret: "rzp_secret",
        smtpPass: "smtp-pass",
        headers: {
          cookie: "crescent_session=abc",
          authorization: "Bearer xyz",
        },
      },
      "Sensitive payload test"
    );

    const output = chunks.join("");
    expect(output).not.toContain("plain-password");
    expect(output).not.toContain("raw-reset-token");
    expect(output).not.toContain("raw-verify-token");
    expect(output).not.toContain("123456");
    expect(output).not.toContain("totp-secret");
    expect(output).not.toContain("sk_live_secret");
    expect(output).not.toContain("rzp_secret");
    expect(output).not.toContain("smtp-pass");
    expect(output).not.toContain("crescent_session=abc");
    expect(output).not.toContain("Bearer xyz");
    expect(output).toContain("[REDACTED]");
  });
});
