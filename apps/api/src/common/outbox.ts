import { Prisma, type NotificationOutbox, type PrismaClient } from "@prisma/client";
import { createApiLogger } from "./logger";

const outboxLog = createApiLogger("notifications-outbox");
const RETRY_BACKOFF_SECONDS = [0, 30, 120, 600, 1800] as const;

export interface OutboxEventInput {
  idempotencyKey: string;
  eventType: string;
  recipientId: string;
  title: string;
  body: string;
  notificationType?: string;
  link?: string | null;
  metadata?: Prisma.InputJsonValue;
  maxAttempts?: number;
}

function computeNextRetryAt(nextAttempt: number, from = new Date()): Date {
  const idx = Math.min(
    RETRY_BACKOFF_SECONDS.length - 1,
    Math.max(0, nextAttempt)
  );
  return new Date(from.getTime() + RETRY_BACKOFF_SECONDS[idx] * 1000);
}

export async function enqueueOutboxEvents(
  tx: Prisma.TransactionClient,
  events: OutboxEventInput[]
): Promise<number> {
  if (events.length === 0) return 0;

  const result = await tx.notificationOutbox.createMany({
    data: events.map((e) => ({
      idempotencyKey: e.idempotencyKey,
      eventType: e.eventType,
      recipientId: e.recipientId,
      title: e.title,
      body: e.body,
      notificationType: e.notificationType || "INFO",
      link: e.link ?? null,
      metadata: e.metadata ?? undefined,
      status: "PENDING",
      attemptCount: 0,
      maxAttempts: e.maxAttempts ?? 5,
      nextRetryAt: new Date(),
    })),
    skipDuplicates: true,
  });

  return result.count;
}

export async function dispatchOutboxBestEffort(
  prisma: PrismaClient,
  idempotencyKeys: string[]
): Promise<void> {
  if (idempotencyKeys.length === 0) return;

  try {
    const claimedIds = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id
        FROM "NotificationOutbox"
        WHERE status IN ('PENDING', 'RETRY')
          AND "nextRetryAt" <= NOW()
          AND "idempotencyKey" IN (${Prisma.join(idempotencyKeys)})
        ORDER BY "createdAt" ASC
        LIMIT ${idempotencyKeys.length}
        FOR UPDATE SKIP LOCKED
      `;
      if (rows.length === 0) return [] as string[];
      const ids = rows.map((r) => r.id);
      await tx.notificationOutbox.updateMany({
        where: { id: { in: ids } },
        data: { status: "PROCESSING", lockedAt: new Date() },
      });
      return ids;
    });

    if (claimedIds.length === 0) return;

    const events: NotificationOutbox[] =
      await prisma.notificationOutbox.findMany({
        where: { id: { in: claimedIds } },
        orderBy: { createdAt: "asc" },
      });

    for (const ev of events) {
      const nextAttempt = ev.attemptCount + 1;
      try {
        await prisma.$transaction(async (tx) => {
          await tx.notification.upsert({
            where: { outboxId: ev.id },
            create: {
              userId: ev.recipientId,
              title: ev.title,
              body: ev.body,
              type: ev.notificationType,
              link: ev.link,
              outboxId: ev.id,
            },
            update: {},
          });
          await tx.notificationOutbox.update({
            where: { id: ev.id },
            data: {
              status: "SENT",
              attemptCount: nextAttempt,
              processedAt: new Date(),
              lockedAt: null,
              lastError: null,
            },
          });
        });
      } catch (err) {
        const isDead = nextAttempt >= ev.maxAttempts;
        const safeError = (
          err instanceof Error ? err.message : "Delivery failed"
        ).slice(0, 500);
        await prisma.notificationOutbox.update({
          where: { id: ev.id },
          data: {
            status: isDead ? "DEAD" : "RETRY",
            attemptCount: nextAttempt,
            nextRetryAt: isDead
              ? ev.nextRetryAt
              : computeNextRetryAt(nextAttempt),
            lockedAt: null,
            lastError: safeError,
          },
        });
      }
    }
  } catch (err) {
    outboxLog.error(
      { err },
      "Immediate outbox dispatch failed; events remain queued"
    );
  }
}
