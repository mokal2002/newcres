export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }
  if (process.env.NEXT_PHASE === "phase-production-build") {
    return;
  }

  const { exitOnInvalidProductionStartupEnv } = await import("@/lib/env");
  const { createLogger } = await import("@/lib/logger");

  exitOnInvalidProductionStartupEnv((err) => {
    createLogger("instrumentation").fatal(
      { err },
      "Production startup environment validation failed"
    );
  });
}
