import { prisma } from "../src/lib/prisma";
import { processOutboxBatch } from "../src/lib/notifications-outbox";

const POLL_INTERVAL_MS = Number(process.env.OUTBOX_POLL_INTERVAL_MS || "5000");
const BATCH_SIZE = Number(process.env.OUTBOX_BATCH_SIZE || "25");
const runOnce = process.argv.includes("--once");

let shuttingDown = false;

function logStructured(level: "info" | "error", event: string, data: Record<string, unknown> = {}) {
  const entry = JSON.stringify({
    ts: new Date().toISOString(),
    service: "notification-worker",
    level,
    event,
    ...data,
  });
  if (level === "error") {
    console.error(entry);
  } else {
    console.log(entry);
  }
}

function handleSignal(sig: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logStructured("info", "shutdown_signal", { signal: sig });
}

process.on("SIGINT", () => handleSignal("SIGINT"));
process.on("SIGTERM", () => handleSignal("SIGTERM"));

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  logStructured("info", "worker_started", {
    mode: runOnce ? "once" : "daemon",
    pollIntervalMs: POLL_INTERVAL_MS,
    batchSize: BATCH_SIZE,
    nodeEnv: process.env.NODE_ENV || "development",
  });

  while (!shuttingDown) {
    try {
      const res = await processOutboxBatch({ batchSize: BATCH_SIZE });
      if (res.claimed > 0 || res.recovered > 0) {
        logStructured("info", "batch_processed", {
          recovered: res.recovered,
          claimed: res.claimed,
          sent: res.sent,
          retried: res.retried,
          dead: res.dead,
          durationMs: res.durationMs,
        });
      }
    } catch (err) {
      logStructured("error", "batch_error", {
        error: err instanceof Error ? err.message : String(err),
      });
    }

    if (runOnce || shuttingDown) break;
    await sleep(POLL_INTERVAL_MS);
  }

  await prisma.$disconnect();
  logStructured("info", "worker_stopped");
}

main().catch(async (err) => {
  logStructured("error", "fatal_error", {
    error: err instanceof Error ? err.message : String(err),
  });
  await prisma.$disconnect();
  process.exit(1);
});
