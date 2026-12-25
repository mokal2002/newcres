import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, logAdminAction } from "@/lib/admin";
import { AuthError } from "@/lib/auth";
import { PaymentService } from "@/lib/payments/payment-service";
import { roundMoney } from "@/lib/scheduling";
import { dispatchOutboxBestEffort, enqueueOutboxEvents } from "@/lib/notifications-outbox";

const createRefundSchema = z.object({
  bookingId: z.string().min(1),
  userId: z.string().min(1),
  amount: z.coerce.number().positive(),
  reason: z.string().min(3).max(1000),
});

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const { searchParams } = new URL(request.url);
    const rawPage = searchParams.get("page");
    const rawPageSize = searchParams.get("pageSize");
    const isPaginated = rawPage !== null || rawPageSize !== null;
    const page = isPaginated ? Math.max(1, Number(rawPage || "1")) : 1;
    const pageSize = isPaginated ? Math.min(100, Math.max(1, Number(rawPageSize || "20"))) : 100;

    const [refunds, total] = isPaginated
      ? await Promise.all([
          prisma.refundRequest.findMany({
            orderBy: { createdAt: "desc" },
            skip: (page - 1) * pageSize,
            take: pageSize,
            include: {
              user: { select: { id: true, name: true, email: true } },
            },
          }),
          prisma.refundRequest.count(),
        ])
      : [
          await prisma.refundRequest.findMany({
            orderBy: { createdAt: "desc" },
            take: 100,
            include: {
              user: { select: { id: true, name: true, email: true } },
            },
          }),
          0,
        ];

    const bookingIds = Array.from(new Set(refunds.map((r) => r.bookingId)));
    const paidCommissions = bookingIds.length
      ? await prisma.commission.findMany({
          where: { bookingId: { in: bookingIds }, payoutId: { not: null } },
          select: { bookingId: true, payoutId: true, netAmount: true, status: true },
        })
      : [];
    const paidMap = new Map(paidCommissions.map((c) => [c.bookingId, c]));
    const enrichedRefunds = refunds.map((r) => {
      const comm = paidMap.get(r.bookingId);
      return {
        ...r,
        postPayoutReconciliationRequired: Boolean(r.status === "PROCESSED" && comm),
        linkedPayoutId: comm?.payoutId ?? null,
      };
    });

    if (isPaginated) {
      return NextResponse.json({
        refunds: enrichedRefunds,
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        },
      });
    }

    return NextResponse.json({ refunds: enrichedRefunds });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load refund requests" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin();
    const body = await request.json();
    const parsed = createRefundSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid refund request" },
        { status: 400 }
      );
    }

    const booking = await prisma.booking.findUnique({
      where: { id: parsed.data.bookingId },
      select: { id: true, customerId: true, paymentStatus: true, totalPrice: true },
    });
    if (!booking) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }
    if (booking.paymentStatus !== "PAID") {
      return NextResponse.json(
        { error: "Only paid bookings can be refunded." },
        { status: 400 }
      );
    }
    if (parsed.data.amount > Number(booking.totalPrice)) {
      return NextResponse.json(
        { error: "Refund amount cannot exceed booking total." },
        { status: 400 }
      );
    }

    const refund = await prisma.refundRequest.create({
      data: {
        ...parsed.data,
        amount: roundMoney(parsed.data.amount),
      },
    });

    await logAdminAction({
      adminId: admin.id,
      action: "CREATE_REFUND_REQUEST",
      entityType: "RefundRequest",
      entityId: refund.id,
      newValues: { bookingId: refund.bookingId, amount: Number(refund.amount) },
    });

    return NextResponse.json({ refund }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to create refund request" }, { status: 500 });
  }
}

import { createLogger, getRequestId } from "@/lib/logger";

export async function PATCH(request: Request) {
  const requestId = getRequestId(request);
  const log = createLogger("api.admin.refunds", { requestId });
  try {
    const admin = await requireAdmin();
    const { id, status, adminNotes, creditToWallet } = await request.json();
    if (!id || !["APPROVED", "REJECTED", "PROCESSED"].includes(status)) {
      return NextResponse.json({ error: "Invalid refund action" }, { status: 400 });
    }

    const existing = await prisma.refundRequest.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Refund request not found" }, { status: 404 });
    }

    const result = await prisma.$transaction(async (tx) => {
      const claimed = await tx.refundRequest.updateMany({
        where: { id, status: { notIn: ["PROCESSED", "REJECTED"] } },
        data: {
          status,
          adminNotes: adminNotes ?? existing.adminNotes,
          processedBy: admin.id,
          processedAt: new Date(),
        },
      });
      if (claimed.count === 0) {
        throw new Error("ALREADY_FINALIZED");
      }

      const updated = await tx.refundRequest.findUnique({ where: { id } });

      if (status === "PROCESSED" && creditToWallet) {
        const user = await tx.user.findUnique({ where: { id: existing.userId } });
        if (user) {
          const newBal = roundMoney(Number(user.walletBalance) + Number(existing.amount));
          await tx.user.update({
            where: { id: user.id },
            data: { walletBalance: newBal },
          });
          await tx.walletLedger.create({
            data: {
              userId: user.id,
              type: "REFUND",
              amount: existing.amount,
              balanceAfter: newBal,
              referenceId: existing.bookingId,
              reason: `Refund processed: ${existing.reason}`,
              createdBy: admin.id,
            },
          });
        }
      }

      if (status === "PROCESSED") {
        await tx.booking.updateMany({
          where: { id: existing.bookingId },
          data: { paymentStatus: "REFUNDED", status: "CANCELLED" },
        });
        await tx.payment.updateMany({
          where: { bookingId: existing.bookingId, status: "PAID" },
          data: { status: "REFUNDED", refundStatus: "REFUNDED", refundedAmount: existing.amount },
        });
        await tx.commission.updateMany({
          where: { bookingId: existing.bookingId, status: "UNPAID", payoutId: null },
          data: { status: "REFUNDED" },
        });
      }

      if (status === "PROCESSED" || status === "REJECTED") {
        await enqueueOutboxEvents(tx, [
          {
            idempotencyKey: `refund:${id}:${status}`,
            eventType: `REFUND_${status}`,
            recipientId: existing.userId,
            title: status === "PROCESSED" ? "Refund Processed" : "Refund Request Rejected",
            body:
              status === "PROCESSED"
                ? `Your refund of ₹${Number(existing.amount).toFixed(2)} has been processed.`
                : `Your refund request of ₹${Number(existing.amount).toFixed(2)} was rejected.`,
            notificationType: "PAYMENT",
            link: "/dashboard?tab=bookings",
            metadata: { refundId: id, bookingId: existing.bookingId, status },
          },
        ]);
      }

      return updated;
    });

    if (status === "PROCESSED" || status === "REJECTED") {
      await dispatchOutboxBestEffort([`refund:${id}:${status}`]);
    }

    if (status === "PROCESSED") {
      await PaymentService.refundBookingPayment({
        bookingId: existing.bookingId,
        amount: Number(existing.amount),
        reason: existing.reason,
      }).catch((err) => log.warn({ err, bookingId: existing.bookingId }, "Gateway refund sync note"));
    }

    log.info(
      { event: "refund_processed", refundId: id, bookingId: existing.bookingId, status },
      "Refund request processed"
    );

    await logAdminAction({
      adminId: admin.id,
      action: `REFUND_${status}`,
      entityType: "RefundRequest",
      entityId: id,
      previousValues: { status: existing.status },
      newValues: { status, creditToWallet: Boolean(creditToWallet) },
      reason: adminNotes ?? null,
    });

    return NextResponse.json({ refund: result });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof Error && err.message === "ALREADY_FINALIZED") {
      return NextResponse.json({ error: "Refund request has already been processed or rejected" }, { status: 409 });
    }
    return NextResponse.json({ error: "Failed to process refund" }, { status: 500 });
  }
}
