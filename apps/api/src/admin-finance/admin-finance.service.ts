import { Inject, Injectable } from "@nestjs/common";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { AuthApiException, type SessionUser } from "../auth/auth.types";
import { PRISMA_CLIENT } from "../auth/auth.service";
import {
  buildPaginationMeta,
  logAdminAction,
  parsePaginationParams,
  toCsv,
} from "../common/admin";
import { dispatchOutboxBestEffort, enqueueOutboxEvents } from "../common/outbox";
import { roundMoney } from "../common/scheduling";
import { PaymentsService } from "../payments/payments.service";
import { PayoutsService } from "../payouts/payouts.service";

const walletAdjustSchema = z.object({
  userId: z.string().min(1),
  type: z.enum(["CREDIT", "DEBIT"]),
  amount: z.coerce.number().positive().max(100000),
  reason: z.string().min(4, "Reason is required for ledger audit").max(500),
});

const createRefundSchema = z.object({
  bookingId: z.string().min(1),
  userId: z.string().min(1),
  amount: z.coerce.number().positive(),
  reason: z.string().min(3).max(1000),
});

@Injectable()
export class AdminFinanceService {
  constructor(
    @Inject(PRISMA_CLIENT) private readonly prisma: PrismaClient,
    private readonly paymentsService: PaymentsService,
    private readonly payoutsService: PayoutsService
  ) {}

  // --- FINANCE ---

  async getFinance(query: {
    view?: string;
    exportType?: string;
    page?: string;
    pageSize?: string;
  }): Promise<
    | { kind: "csv"; csv: string; filename: string }
    | { kind: "json"; body: Record<string, unknown> }
  > {
    const view = query.view || "transactions";
    const { page, pageSize, skip, take } = parsePaginationParams(
      query.page,
      query.pageSize,
      { defaultPageSize: 20, maxPageSize: 100 }
    );

    if (
      view === "transactions" ||
      view === "bank-transfers" ||
      view === "cod"
    ) {
      const where =
        view === "bank-transfers"
          ? { method: "BANK_TRANSFER" }
          : view === "cod"
            ? { method: "CASH_ON_DELIVERY" }
            : {};

      if (query.exportType === "csv") {
        const payments = await this.prisma.payment.findMany({
          where,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 500,
          include: {
            user: { select: { id: true, name: true, email: true } },
            booking: {
              select: {
                id: true,
                bookingNumber: true,
                status: true,
                paymentStatus: true,
                service: { select: { title: true } },
              },
            },
          },
        });
        const csv = toCsv(
          [
            "Payment ID",
            "Booking #",
            "User",
            "Method",
            "Amount",
            "Currency",
            "Status",
            "Date",
          ],
          payments.map((p) => [
            p.id,
            p.booking.bookingNumber,
            p.user.email,
            p.method,
            Number(p.amount).toFixed(2),
            p.currency,
            p.status,
            p.createdAt.toISOString(),
          ])
        );
        return { kind: "csv", csv, filename: `crescent-${view}.csv` };
      }

      const [payments, total] = await Promise.all([
        this.prisma.payment.findMany({
          where,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip,
          take,
          include: {
            user: { select: { id: true, name: true, email: true } },
            booking: {
              select: {
                id: true,
                bookingNumber: true,
                status: true,
                paymentStatus: true,
                service: { select: { title: true } },
              },
            },
          },
        }),
        this.prisma.payment.count({ where }),
      ]);

      return {
        kind: "json",
        body: { payments, ...buildPaginationMeta(page, pageSize, total) },
      };
    }

    if (view === "wallets") {
      const [users, totalUsers, ledgers] = await Promise.all([
        this.prisma.user.findMany({
          orderBy: [{ walletBalance: "desc" }, { id: "desc" }],
          skip,
          take,
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            businessName: true,
            walletBalance: true,
          },
        }),
        this.prisma.user.count(),
        this.prisma.walletLedger.findMany({
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 50,
          include: {
            user: { select: { name: true, email: true, role: true } },
          },
        }),
      ]);
      return {
        kind: "json",
        body: {
          users,
          ledgers,
          ...buildPaginationMeta(page, pageSize, totalUsers),
        },
      };
    }

    if (view === "payouts") {
      const [payouts, total] = await Promise.all([
        this.prisma.payout.findMany({
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip,
          take,
          include: {
            provider: {
              select: {
                id: true,
                name: true,
                email: true,
                businessName: true,
              },
            },
          },
        }),
        this.prisma.payout.count(),
      ]);
      return {
        kind: "json",
        body: { payouts, ...buildPaginationMeta(page, pageSize, total) },
      };
    }

    throw new AuthApiException("Unknown finance view", 400);
  }

  async adjustWallet(admin: SessionUser, body: unknown) {
    const parsed = walletAdjustSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid ledger adjustment",
        400
      );
    }

    const { userId, type, amount, reason } = parsed.data;
    const ledger = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`wallet:${userId}`}))`;

      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user) {
        throw new AuthApiException("User not found", 404);
      }

      const current = Number(user.walletBalance);
      const nextBalance = roundMoney(
        type === "CREDIT" ? current + amount : current - amount
      );
      if (nextBalance < 0) {
        throw new AuthApiException("Wallet balance cannot go negative", 409);
      }

      await tx.user.update({
        where: { id: userId },
        data: { walletBalance: nextBalance },
      });

      return tx.walletLedger.create({
        data: {
          userId,
          type,
          amount,
          balanceAfter: nextBalance,
          reason,
          createdBy: admin.id,
        },
      });
    });

    await logAdminAction(this.prisma, {
      adminId: admin.id,
      action: `WALLET_${type}`,
      entityType: "WalletLedger",
      entityId: ledger.id,
      newValues: { userId, amount, balanceAfter: Number(ledger.balanceAfter) },
      reason,
    });

    return { ledger };
  }

  async patchFinance(
    admin: SessionUser,
    body: {
      paymentId?: string;
      payoutId?: string;
      status?: string;
      reference?: string;
    }
  ) {
    if (body?.paymentId) {
      const { paymentId, status } = body;
      if (!status || !["PAID", "FAILED"].includes(status)) {
        throw new AuthApiException("Invalid payment verification status", 400);
      }
      const payment = await this.paymentsService.verifyPaymentManuallyByAdmin(
        paymentId,
        status as "PAID" | "FAILED"
      );

      await logAdminAction(this.prisma, {
        adminId: admin.id,
        action: `VERIFY_PAYMENT_${status}`,
        entityType: "Payment",
        entityId: paymentId,
        newValues: { status },
      });

      return { payment };
    }

    if (body?.payoutId) {
      const { payoutId, status, reference } = body;
      if (!status || !["PAID", "REJECTED"].includes(status)) {
        throw new AuthApiException("Invalid payout status", 400);
      }
      if (status === "PAID" && !reference?.trim()) {
        throw new AuthApiException(
          "Transfer reference is required before marking a payout as PAID",
          400
        );
      }

      const { payout } = await this.payoutsService.processPayout({
        payoutId,
        status,
        reference,
      });

      await logAdminAction(this.prisma, {
        adminId: admin.id,
        action: `PAYOUT_${status}`,
        entityType: "Payout",
        entityId: payoutId,
        newValues: { status, reference },
      });

      return { payout };
    }

    throw new AuthApiException("Missing paymentId or payoutId", 400);
  }

  // --- REFUNDS ---

  async listRefunds(query: { page?: string; pageSize?: string }) {
    const isPaginated =
      query.page !== undefined || query.pageSize !== undefined;
    const { page, pageSize, skip, take } = parsePaginationParams(
      query.page,
      query.pageSize,
      { defaultPageSize: isPaginated ? 20 : 100, maxPageSize: 100 }
    );

    const [refunds, total] = isPaginated
      ? await Promise.all([
          this.prisma.refundRequest.findMany({
            orderBy: { createdAt: "desc" },
            skip,
            take,
            include: {
              user: { select: { id: true, name: true, email: true } },
            },
          }),
          this.prisma.refundRequest.count(),
        ])
      : [
          await this.prisma.refundRequest.findMany({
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
      ? await this.prisma.commission.findMany({
          where: { bookingId: { in: bookingIds }, payoutId: { not: null } },
          select: {
            bookingId: true,
            payoutId: true,
            netAmount: true,
            status: true,
          },
        })
      : [];
    const paidMap = new Map(paidCommissions.map((c) => [c.bookingId, c]));
    const enrichedRefunds = refunds.map((r) => {
      const comm = paidMap.get(r.bookingId);
      return {
        ...r,
        postPayoutReconciliationRequired: Boolean(
          r.status === "PROCESSED" && comm
        ),
        linkedPayoutId: comm?.payoutId ?? null,
      };
    });

    if (isPaginated) {
      return {
        refunds: enrichedRefunds,
        pagination: buildPaginationMeta(page, pageSize, total),
      };
    }

    return { refunds: enrichedRefunds };
  }

  async createRefund(admin: SessionUser, body: unknown) {
    const parsed = createRefundSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid refund request",
        400
      );
    }

    const booking = await this.prisma.booking.findUnique({
      where: { id: parsed.data.bookingId },
      select: {
        id: true,
        customerId: true,
        paymentStatus: true,
        totalPrice: true,
      },
    });
    if (!booking) {
      throw new AuthApiException("Booking not found", 404);
    }
    if (booking.paymentStatus !== "PAID") {
      throw new AuthApiException(
        "Only paid bookings can be refunded.",
        400
      );
    }
    if (parsed.data.amount > Number(booking.totalPrice)) {
      throw new AuthApiException(
        "Refund amount cannot exceed booking total.",
        400
      );
    }

    const refund = await this.prisma.refundRequest.create({
      data: {
        ...parsed.data,
        amount: roundMoney(parsed.data.amount),
      },
    });

    await logAdminAction(this.prisma, {
      adminId: admin.id,
      action: "CREATE_REFUND_REQUEST",
      entityType: "RefundRequest",
      entityId: refund.id,
      newValues: { bookingId: refund.bookingId, amount: Number(refund.amount) },
    });

    return { refund };
  }

  async processRefund(
    admin: SessionUser,
    body: {
      id?: string;
      status?: string;
      adminNotes?: string;
      creditToWallet?: boolean;
    }
  ) {
    const id = body?.id;
    const status = body?.status;
    if (
      !id ||
      !status ||
      !["APPROVED", "REJECTED", "PROCESSED"].includes(status)
    ) {
      throw new AuthApiException("Invalid refund action", 400);
    }

    if (status === "APPROVED" || status === "REJECTED") {
      const { existing, updated } = await this.prisma.$transaction(
        async (tx) => {
          const current = await tx.refundRequest.findUnique({ where: { id } });
          if (!current) {
            throw new AuthApiException("Refund request not found", 404);
          }

          const claimed = await tx.refundRequest.updateMany({
            where: {
              id,
              status: { notIn: ["PROCESSED", "REJECTED", "PROCESSING"] },
            },
            data: {
              status,
              adminNotes: body?.adminNotes ?? current.adminNotes,
              processedBy: admin.id,
              processedAt: new Date(),
            },
          });
          if (claimed.count === 0) {
            throw new AuthApiException(
              "Refund request has already been processed or rejected",
              409
            );
          }

          const next = await tx.refundRequest.findUniqueOrThrow({
            where: { id },
          });

          if (status === "REJECTED") {
            await enqueueOutboxEvents(tx, [
              {
                idempotencyKey: `refund:${id}:REJECTED`,
                eventType: "REFUND_REJECTED",
                recipientId: current.userId,
                title: "Refund Request Rejected",
                body: `Your refund request of ₹${Number(current.amount).toFixed(2)} was rejected.`,
                notificationType: "PAYMENT",
                link: "/dashboard?tab=bookings",
                metadata: { refundId: id, bookingId: current.bookingId, status },
              },
            ]);
          }

          return { existing: current, updated: next };
        }
      );

      if (status === "REJECTED") {
        await dispatchOutboxBestEffort(this.prisma, [`refund:${id}:REJECTED`]);
      }

      await logAdminAction(this.prisma, {
        adminId: admin.id,
        action: `REFUND_${status}`,
        entityType: "RefundRequest",
        entityId: id,
        previousValues: { status: existing.status },
        newValues: { status, creditToWallet: Boolean(body?.creditToWallet) },
        reason: body?.adminNotes ?? null,
      });

      return { refund: updated };
    }

    // status === "PROCESSED": 1) Claim atomically as PROCESSING
    const existing = await this.prisma.$transaction(async (tx) => {
      const current = await tx.refundRequest.findUnique({ where: { id } });
      if (!current) {
        throw new AuthApiException("Refund request not found", 404);
      }
      const claimed = await tx.refundRequest.updateMany({
        where: {
          id,
          status: { notIn: ["PROCESSED", "REJECTED", "PROCESSING"] },
        },
        data: {
          status: "PROCESSING",
          processedBy: admin.id,
        },
      });
      if (claimed.count === 0) {
        throw new AuthApiException(
          "Refund request has already been processed or rejected",
          409
        );
      }
      return current;
    });

    // 2) Execute external gateway refund BEFORE finalizing DB PROCESSED
    try {
      await this.paymentsService.refundBookingPayment({
        bookingId: existing.bookingId,
        amount: Number(existing.amount),
        reason: existing.reason,
        idempotencyKey: `refund_req_${id}`,
      });
    } catch (err) {
      await this.prisma.refundRequest
        .update({
          where: { id },
          data: {
            status: existing.status,
            processedBy: existing.processedBy,
          },
        })
        .catch(() => {});
      throw err;
    }

    // 3) Finalize DB state atomically (with per-user wallet advisory lock)
    const updated = await this.prisma.$transaction(async (tx) => {
      if (body?.creditToWallet) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`wallet:${existing.userId}`}))`;
        const user = await tx.user.findUnique({
          where: { id: existing.userId },
        });
        if (user) {
          const newBal = roundMoney(
            Number(user.walletBalance) + Number(existing.amount)
          );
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

      const finalized = await tx.refundRequest.update({
        where: { id },
        data: {
          status: "PROCESSED",
          adminNotes: body?.adminNotes ?? existing.adminNotes,
          processedBy: admin.id,
          processedAt: new Date(),
        },
      });

      await tx.booking.updateMany({
        where: { id: existing.bookingId },
        data: { paymentStatus: "REFUNDED", status: "CANCELLED" },
      });
      await tx.payment.updateMany({
        where: { bookingId: existing.bookingId, status: "PAID" },
        data: {
          status: "REFUNDED",
          refundStatus: "REFUNDED",
          refundedAmount: existing.amount,
        },
      });
      await tx.commission.updateMany({
        where: {
          bookingId: existing.bookingId,
          status: "UNPAID",
          payoutId: null,
        },
        data: { status: "REFUNDED" },
      });

      await enqueueOutboxEvents(tx, [
        {
          idempotencyKey: `refund:${id}:PROCESSED`,
          eventType: "REFUND_PROCESSED",
          recipientId: existing.userId,
          title: "Refund Processed",
          body: `Your refund of ₹${Number(existing.amount).toFixed(2)} has been processed.`,
          notificationType: "PAYMENT",
          link: "/dashboard?tab=bookings",
          metadata: {
            refundId: id,
            bookingId: existing.bookingId,
            status: "PROCESSED",
          },
        },
      ]);

      return finalized;
    });

    await dispatchOutboxBestEffort(this.prisma, [`refund:${id}:PROCESSED`]);

    await logAdminAction(this.prisma, {
      adminId: admin.id,
      action: "REFUND_PROCESSED",
      entityType: "RefundRequest",
      entityId: id,
      previousValues: { status: existing.status },
      newValues: {
        status: "PROCESSED",
        creditToWallet: Boolean(body?.creditToWallet),
      },
      reason: body?.adminNotes ?? null,
    });

    return { refund: updated };
  }
}
