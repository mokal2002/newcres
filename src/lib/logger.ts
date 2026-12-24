import crypto from "node:crypto";
import pino from "pino";

const VALID_REQUEST_ID = /^[a-zA-Z0-9._-]{8,64}$/;

const REDACT_PATHS = [
  "password",
  "currentPassword",
  "newPassword",
  "passwordHash",
  "token",
  "resetToken",
  "verificationToken",
  "otp",
  "code",
  "jwt",
  "sessionToken",
  "cookie",
  "cookies",
  "authorization",
  "secret",
  "apiKey",
  "stripeSecretKey",
  "stripeWebhookSecret",
  "razorpayKeySecret",
  "razorpayWebhookSecret",
  "smtpPass",
  "*.password",
  "*.currentPassword",
  "*.newPassword",
  "*.passwordHash",
  "*.token",
  "*.resetToken",
  "*.verificationToken",
  "*.otp",
  "*.jwt",
  "*.cookie",
  "*.authorization",
  "*.secret",
  "*.apiKey",
  "headers.cookie",
  "headers.authorization",
  "req.headers.cookie",
  "req.headers.authorization",
];

const rootLogger = pino({
  level: process.env.LOG_LEVEL || (process.env.NODE_ENV === "test" ? "warn" : "info"),
  base: {
    service: "crescent",
    env: process.env.NODE_ENV || "development",
  },
  timestamp: pino.stdTimeFunctions.isoTime,
  serializers: {
    err: pino.stdSerializers.err,
    error: pino.stdSerializers.err,
  },
  redact: {
    paths: REDACT_PATHS,
    censor: "[REDACTED]",
  },
});

export function createLogger(
  component: string,
  context: Record<string, unknown> = {}
) {
  return rootLogger.child({ component, ...context });
}

export function getRequestId(source?: Request | Headers | null): string {
  if (source) {
    const headers = source instanceof Headers ? source : source.headers;
    const incoming =
      headers.get("x-request-id") || headers.get("x-correlation-id");
    if (incoming && VALID_REQUEST_ID.test(incoming.trim())) {
      return incoming.trim();
    }
  }
  return crypto.randomUUID();
}

export function attachRequestId<T extends Response>(
  response: T,
  requestId: string
): T {
  response.headers.set("x-request-id", requestId);
  return response;
}

export function maskIpAddress(ip: string | null | undefined): string | null {
  if (!ip || ip === "unknown") return null;
  const trimmed = ip.trim();
  if (trimmed.includes(".")) {
    const parts = trimmed.split(".");
    if (parts.length === 4) {
      return `${parts[0]}.${parts[1]}.${parts[2]}.0`;
    }
  }
  if (trimmed.includes(":")) {
    const parts = trimmed.split(":");
    return `${parts.slice(0, 3).join(":")}::`;
  }
  return "masked";
}

export { rootLogger };
