const isBuildPhase = process.env.NEXT_PHASE === "phase-production-build";

function requireEnv(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value && !isBuildPhase) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value || "";
}

export const env = {
  NODE_ENV: process.env.NODE_ENV || "development",
  DATABASE_URL: requireEnv("DATABASE_URL"),
  AUTH_SECRET: (() => {
    if (isBuildPhase) return "build-time-placeholder-secret-32-chars-min";
    const secret =
      process.env.AUTH_SECRET ||
      (process.env.NODE_ENV === "production"
        ? ""
        : "dev-crescent-local-secret-key-32-chars-minimum");
    if (!secret || secret.length < 32) {
      throw new Error("AUTH_SECRET must be at least 32 characters in production.");
    }
    return secret;
  })(),
  APP_URL: process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
  STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY || "",
  STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET || "",
  SMTP_HOST: process.env.SMTP_HOST || "",
  SMTP_PORT: Number(process.env.SMTP_PORT || "587"),
  SMTP_USER: process.env.SMTP_USER || "",
  SMTP_PASS: process.env.SMTP_PASS || "",
  EMAIL_FROM: process.env.EMAIL_FROM || "Crescent <noreply@crescent.local>",
  TRUST_PROXY_HEADERS: process.env.TRUST_PROXY_HEADERS === "true",
  isStripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
  isSmtpConfigured: Boolean(
    process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS
  ),
};

export function validateProductionStartupEnv(): void {
  if (process.env.NEXT_PHASE === "phase-production-build") {
    return;
  }
  if (process.env.NODE_ENV === "production" && process.env.TRUST_PROXY_HEADERS !== "true") {
    throw new Error(
      'TRUST_PROXY_HEADERS must be set to "true" in production behind a reverse proxy.'
    );
  }
}

export function exitOnInvalidProductionStartupEnv(
  logFatal: (err: unknown) => void
): void {
  try {
    validateProductionStartupEnv();
  } catch (err) {
    logFatal(err);
    process.exit(1);
  }
}
