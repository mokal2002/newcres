import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, logAdminAction } from "@/lib/admin";
import { AuthError } from "@/lib/auth";
import { processOutboxBatch } from "@/lib/notifications-outbox";

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status") || "";

    const [grouped, items] = await Promise.all([
      prisma.notificationOutbox.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      prisma.notificationOutbox.findMany({
        where: status ? { status: status as "PENDING" | "PROCESSING" | "SENT" | "RETRY" | "DEAD" } : {},
        orderBy: { createdAt: "desc" },
        take: 50,
        select: {
          id: true,
          idempotencyKey: true,
          eventType: true,
          recipientId: true,
          notificationType: true,
          status: true,
          attemptCount: true,
          maxAttempts: true,
          nextRetryAt: true,
          lockedAt: true,
          processedAt: true,
          lastError: true,
          createdAt: true,
        },
      }),
    ]);

    const counts: Record<string, number> = {
      PENDING: 0,
      PROCESSING: 0,
      SENT: 0,
      RETRY: 0,
      DEAD: 0,
    };
    for (const g of grouped) {
      counts[g.status] = g._count._all;
    }

    return NextResponse.json({ counts, items });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to inspect notification outbox" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin();
    const { action, id } = (await request.json()) as { action?: string; id?: string };

    if (action === "retry" && id) {
      const updated = await prisma.notificationOutbox.update({
        where: { id },
        data: {
          status: "PENDING",
          nextRetryAt: new Date(),
          lockedAt: null,
          lastError: null,
        },
        select: { id: true, status: true, eventType: true },
      });
      await logAdminAction({
        adminId: admin.id,
        action: "OUTBOX_MANUAL_RETRY",
        entityType: "NotificationOutbox",
        entityId: id,
      });
      return NextResponse.json({ item: updated });
    }

    if (action === "process") {
      const result = await processOutboxBatch({ batchSize: 25 });
      await logAdminAction({
        adminId: admin.id,
        action: "OUTBOX_PROCESS_BATCH",
        entityType: "NotificationOutbox",
        newValues: result,
      });
      return NextResponse.json({ result });
    }

    return NextResponse.json({ error: "Invalid outbox action" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Outbox operation failed" }, { status: 500 });
  }
}
