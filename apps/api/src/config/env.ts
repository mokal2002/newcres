import { z } from "zod";

const BaseApiEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  LOG_LEVEL: z.string().default("info"),
  CORS_ORIGIN: z.string().optional(),
  AUTH_SECRET: z.string().optional(),
  TOTP_ENCRYPTION_KEY: z.string().optional(),
  TOTP_ENFORCEMENT_MODE: z.enum(["optional", "required"]).default("optional"),
  TRUST_PROXY_HEADERS: z.string().optional(),
  NEXT_PUBLIC_APP_URL: z.string().optional(),
  APP_URL: z.string().optional(),
  RESET_TOKEN_TTL_MINUTES: z.coerce.number().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
});

export interface ApiEnv {
  NODE_ENV: "development" | "test" | "production";
  API_PORT: number;
  DATABASE_URL: string;
  LOG_LEVEL: string;
  corsOrigins: string[];
  enableSwagger: boolean;
  trustProxyHeaders: boolean;
  authSecret: string;
  totpEncryptionKey: string;
  totpEnforcementMode: "optional" | "required";
  appUrl: string;
  resetTokenTtlMs: number;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
  emailFrom: string;
  isSmtpConfigured: boolean;
}

function parseCorsOrigins(raw: string): string[] {
  const parts = raw
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  if (parts.length === 0) {
    throw new Error("CORS_ORIGIN must contain at least one valid origin");
  }

  for (const origin of parts) {
    if (origin === "*") {
      throw new Error("CORS_ORIGIN wildcard '*' is not allowed");
    }
    let parsed: URL;
    try {
      parsed = new URL(origin);
    } catch {
      throw new Error(`Invalid CORS_ORIGIN URL: ${origin}`);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error(`CORS_ORIGIN must use http or https: ${origin}`);
    }
    if (parsed.origin !== origin) {
      throw new Error(`CORS_ORIGIN must be an exact origin without path/trailing slash: ${origin}`);
    }
  }

  return parts;
}

export function loadApiEnv(source: NodeJS.ProcessEnv = process.env): ApiEnv {
  const parsed = BaseApiEnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid @crescent/api environment configuration: ${issues}`);
  }

  const data = parsed.data;
  const isProd = data.NODE_ENV === "production";

  if (isProd) {
    if (!data.AUTH_SECRET || data.AUTH_SECRET.length < 32) {
      throw new Error(
        "Invalid @crescent/api environment configuration: AUTH_SECRET must be at least 32 characters in production"
      );
    }
    if (data.TRUST_PROXY_HEADERS !== "true") {
      throw new Error(
        'Invalid @crescent/api environment configuration: TRUST_PROXY_HEADERS must be "true" in production'
      );
    }
    if (!data.CORS_ORIGIN || !data.CORS_ORIGIN.trim()) {
      throw new Error(
        "Invalid @crescent/api environment configuration: CORS_ORIGIN is required in production"
      );
    }
    if (!data.TOTP_ENCRYPTION_KEY || data.TOTP_ENCRYPTION_KEY.length < 32) {
      throw new Error(
        "Invalid @crescent/api environment configuration: TOTP_ENCRYPTION_KEY must be at least 32 characters in production"
      );
    }
    if (data.TOTP_ENCRYPTION_KEY === data.AUTH_SECRET) {
      throw new Error(
        "Invalid @crescent/api environment configuration: TOTP_ENCRYPTION_KEY must not reuse AUTH_SECRET"
      );
    }
  }

  const rawCors = data.CORS_ORIGIN?.trim() || "http://localhost:3000";
  const corsOrigins = parseCorsOrigins(rawCors);
  const authSecret =
    data.AUTH_SECRET && data.AUTH_SECRET.length > 0
      ? data.AUTH_SECRET
      : "dev-crescent-local-secret-key-32-chars-minimum";
  const totpEncryptionKey =
    data.TOTP_ENCRYPTION_KEY && data.TOTP_ENCRYPTION_KEY.length > 0
      ? data.TOTP_ENCRYPTION_KEY
      : "dev-crescent-totp-encryption-key-32-chars-min";
  const appUrl = (data.APP_URL || data.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
  const rawTtl = data.RESET_TOKEN_TTL_MINUTES ?? 30;
  const safeTtlMins = Number.isFinite(rawTtl) && rawTtl >= 5 && rawTtl <= 120 ? rawTtl : 30;
  const smtpHost = data.SMTP_HOST?.trim() || "";
  const smtpPort = data.SMTP_PORT ?? 587;
  const smtpUser = data.SMTP_USER?.trim() || "";
  const smtpPass = data.SMTP_PASS || "";
  const emailFrom = data.EMAIL_FROM?.trim() || "Crescent <noreply@crescent.local>";

  return {
    NODE_ENV: data.NODE_ENV,
    API_PORT: data.API_PORT,
    DATABASE_URL: data.DATABASE_URL,
    LOG_LEVEL: data.LOG_LEVEL,
    corsOrigins,
    enableSwagger: !isProd,
    trustProxyHeaders: data.TRUST_PROXY_HEADERS === "true",
    authSecret,
    totpEncryptionKey,
    totpEnforcementMode: data.TOTP_ENFORCEMENT_MODE,
    appUrl,
    resetTokenTtlMs: safeTtlMins * 60 * 1000,
    smtpHost,
    smtpPort,
    smtpUser,
    smtpPass,
    emailFrom,
    isSmtpConfigured: Boolean(smtpHost && smtpUser && smtpPass),
  };
}
