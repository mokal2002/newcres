import { writeFile } from "node:fs/promises";
import { prisma } from "../src/lib/prisma";
import { processOutboxBatch } from "../src/lib/notifications-outbox";
import { createLogger } from "../src/lib/logger";

const POLL_INTERVAL_MS = Number(process.env.OUTBOX_POLL_INTERVAL_MS || "5000");
const BATCH_SIZE = Number(process.env.OUTBOX_BATCH_SIZE || "25");
const HEARTBEAT_FILE = process.env.WORKER_HEARTBEAT_FILE || "/tmp/crescent-worker-heartbeat";
const runOnce = process.argv.includes("--once");
const workerLog = createLogger("notification-worker");

let shuttingDown = false;

function handleSignal(sig: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  workerLog.info({ event: "shutdown_signal", signal: sig }, "Worker shutdown signal received");
}

process.on("SIGINT", () => handleSignal("SIGINT"));
process.on("SIGTERM", () => handleSignal("SIGTERM"));

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  workerLog.info(
    {
      event: "worker_started",
      mode: runOnce ? "once" : "daemon",
      pollIntervalMs: POLL_INTERVAL_MS,
      batchSize: BATCH_SIZE,
    },
    "Notification worker started"
  );

  while (!shuttingDown) {
    try {
      const res = await processOutboxBatch({ batchSize: BATCH_SIZE });
      if (!runOnce) {
        await writeFile(HEARTBEAT_FILE, new Date().toISOString(), "utf8").catch(() => {});
      }
      if (res.claimed > 0 || res.recovered > 0) {
        workerLog.info(
          {
            event: "batch_processed",
            recovered: res.recovered,
            claimed: res.claimed,
            sent: res.sent,
            retried: res.retried,
            dead: res.dead,
            durationMs: res.durationMs,
          },
          "Outbox batch processed"
        );
      }
    } catch (err) {
      workerLog.error({ event: "batch_error", err }, "Outbox batch error");
    }

    if (runOnce || shuttingDown) break;
    await sleep(POLL_INTERVAL_MS);
  }

  await prisma.$disconnect();
  workerLog.info({ event: "worker_stopped" }, "Notification worker stopped");
}

main().catch(async (err) => {
  workerLog.error({ event: "fatal_error", err }, "Notification worker fatal error");
  await prisma.$disconnect();
  process.exit(1);
});
