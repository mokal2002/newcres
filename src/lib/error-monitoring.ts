import { createLogger } from "./logger";

const log = createLogger("error-monitoring");
const reportedErrors = new WeakSet<object>();

const SENSITIVE_KEYS = new Set([
  "password",
  "currentpassword",
  "newpassword",
  "passwordhash",
  "token",
  "resettoken",
  "verificationtoken",
  "otp",
  "jwt",
  "cookie",
  "authorization",
  "secret",
  "apikey",
  "stripesecretkey",
  "stripewebhooksecret",
  "razorpaykeysecret",
  "razorpaywebhooksecret",
  "email",
  "phone",
  "address",
]);

function sanitizeContext(
  input: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      out[k] = "[REDACTED]";
    } else if (v && typeof v === "object" && !Array.isArray(v)) {
      out[k] = sanitizeContext(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function getMonitoringDsn(): string | null {
  const dsn = (
    process.env.SENTRY_DSN ||
    process.env.ERROR_MONITORING_DSN ||
    ""
  ).trim();
  return dsn || null;
}

export function isErrorMonitoringEnabled(): boolean {
  return Boolean(getMonitoringDsn());
}

/**
 * Optional Sentry-compatible error reporting.
 * No-op when SENTRY_DSN / ERROR_MONITORING_DSN is not configured.
 */
export async function captureException(
  error: unknown,
  context: {
    component: string;
    requestId?: string;
    extra?: Record<string, unknown>;
  }
): Promise<void> {
  const dsn = getMonitoringDsn();
  if (!dsn) return;

  if (error && typeof error === "object") {
    if (reportedErrors.has(error)) return;
    reportedErrors.add(error);
  }

  try {
    const parsed = new URL(dsn);
    const projectId = parsed.pathname.replace(/^\//, "");
    const publicKey = parsed.username;
    if (!projectId || !publicKey) return;

    const endpoint = `${parsed.protocol}//${parsed.host}/api/${projectId}/envelope/`;
    const errObj = error instanceof Error ? error : new Error(String(error));

    const header = JSON.stringify({
      sent_at: new Date().toISOString(),
      dsn,
    });
    const itemHeader = JSON.stringify({ type: "event" });
    const eventPayload = JSON.stringify({
      event_id: crypto.randomUUID().replace(/-/g, ""),
      timestamp: Math.floor(Date.now() / 1000),
      level: "error",
      platform: "node",
      environment: process.env.NODE_ENV || "development",
      logger: context.component,
      tags: {
        component: context.component,
        ...(context.requestId ? { requestId: context.requestId } : {}),
      },
      extra: context.extra ? sanitizeContext(context.extra) : undefined,
      exception: {
        values: [
          {
            type: errObj.name,
            value: errObj.message,
          },
        ],
      },
    });

    await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-sentry-envelope",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${publicKey}`,
      },
      body: `${header}\n${itemHeader}\n${eventPayload}`,
      signal: AbortSignal.timeout(3000),
    });
  } catch (sendErr) {
    log.warn(
      { err: sendErr, component: context.component, requestId: context.requestId },
      "Optional error monitoring dispatch failed"
    );
  }
}
