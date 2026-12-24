import { prisma } from "../src/lib/prisma";
import { processOutboxBatch } from "../src/lib/notifications-outbox";

const POLL_INTERVAL_MS = Number(process.env.OUTBOX_POLL_INTERVAL_MS || "5000");
const BATCH_SIZE = Number(process.env.OUTBOX_BATCH_SIZE || "25");
const runOnce = process.argv.includes("--once");

let shuttingDown = false;

function handleSignal(sig: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[NotificationWorker] Received ${sig}, shutting down gracefully...`);
}

process.on("SIGINT", () => handleSignal("SIGINT"));
process.on("SIGTERM", () => handleSignal("SIGTERM"));

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  console.log(
    `[NotificationWorker] Started (mode=${runOnce ? "once" : "daemon"}, pollMs=${POLL_INTERVAL_MS}, batchSize=${BATCH_SIZE})`
  );

  while (!shuttingDown) {
    try {
      const res = await processOutboxBatch({ batchSize: BATCH_SIZE });
      if (res.claimed > 0 || res.recovered > 0) {
        console.log(
          `[NotificationWorker] recovered=${res.recovered} claimed=${res.claimed} sent=${res.sent} retried=${res.retried} dead=${res.dead} durationMs=${res.durationMs}`
        );
      }
    } catch (err) {
      console.error("[NotificationWorker] Batch error:", err instanceof Error ? err.message : err);
    }

    if (runOnce || shuttingDown) break;
    await sleep(POLL_INTERVAL_MS);
  }

  await prisma.$disconnect();
  console.log("[NotificationWorker] Stopped cleanly.");
}

main().catch(async (err) => {
  console.error("[NotificationWorker] Fatal error:", err);
  await prisma.$disconnect();
  process.exit(1);
});
