import crypto from "node:crypto";
import pino, { type DestinationStream } from "pino";

const VALID_REQUEST_ID = /^[a-zA-Z0-9._-]{8,64}$/;

export const API_REDACT_PATHS = [
  "password",
  "currentPassword",
  "newPassword",
  "passwordHash",
  "token",
  "resetToken",
  "verificationToken",
  "otp",
  "code",
  "totpSecret",
  "totpSecretEncrypted",
  "recoveryCode",
  "recoveryCodes",
  "challengeToken",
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

function buildLoggerOptions() {
  return {
    level: process.env.LOG_LEVEL || (process.env.NODE_ENV === "test" ? "warn" : "info"),
    base: {
      service: "crescent-api",
      env: process.env.NODE_ENV || "development",
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: API_REDACT_PATHS,
      censor: "[REDACTED]",
    },
  };
}

export const apiRootLogger = pino(buildLoggerOptions());

export function createApiLogger(
  component: string,
  context: Record<string, unknown> = {}
) {
  return apiRootLogger.child({ component, ...context });
}

export function createApiLoggerWithDestination(
  destination: DestinationStream,
  component: string
) {
  return pino({ ...buildLoggerOptions(), level: "info" }, destination).child({
    component,
  });
}

export function resolveRequestId(
  headerValue?: string | string[] | null
): string {
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (raw && VALID_REQUEST_ID.test(raw.trim())) {
    return raw.trim();
  }
  return crypto.randomUUID();
}

/**
 * Strips query parameters and fragments before logging HTTP paths
 * so sensitive query parameters (e.g. reset tokens) never appear in logs.
 */
export function sanitizeLogPath(rawUrl: string): string {
  if (!rawUrl) return "/";
  const qIdx = rawUrl.indexOf("?");
  const hIdx = rawUrl.indexOf("#");
  const cuts = [qIdx, hIdx].filter((i) => i >= 0);
  const end = cuts.length > 0 ? Math.min(...cuts) : rawUrl.length;
  return rawUrl.slice(0, end) || "/";
}
