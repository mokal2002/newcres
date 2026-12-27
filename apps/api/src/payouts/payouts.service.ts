import { Inject, Injectable } from "@nestjs/common";
import type { PrismaClient } from "@prisma/client";
import { payoutPatchSchema, payoutRequestSchema } from "@crescent/shared";
import { AuthApiException, type SessionUser } from "../auth/auth.types";
import { PRISMA_CLIENT } from "../auth/auth.service";
import { dispatchOutboxBestEffort, enqueueOutboxEvents } from "../common/outbox";
import { roundMoney } from "../common/scheduling";
import { loadApiEnv } from "../config/env";
import { MailService } from "../mail/mail.service";

@Injectable()
export class PayoutsService {
  constructor(
    @Inject(PRISMA_CLIENT) private readonly prisma: PrismaClient,
    private readonly mailService: MailService
  ) {}

  async listPayouts(user: SessionUser, scope?: string) {
    const isAdminAll =
      (user.role === "ADMIN" || user.role === "SUPER_ADMIN") && scope === "all";
    const where = isAdminAll ? {} : { providerId: user.id };

    const [commissions, payouts] = await Promise.all([
      this.prisma.commission.findMany({
        where,
        orderBy: { createdAt: "desc" },
        include: {
          booking: {
            select: {
              bookingNumber: true,
              startDate: true,
              service: { select: { title: true } },
            },
          },
          provider: { select: { id: true, name: true, businessName: true } },
        },
      }),
      this.prisma.payout.findMany({
        where,
        orderBy: { createdAt: "desc" },
        include: {
          provider: {
            select: { id: true, name: true, businessName: true, email: true },
          },
        },
      }),
    ]);

    const totalGross = commissions.reduce(
      (sum, c) => sum + Number(c.grossAmount),
      0
    );
    const totalFees = commissions.reduce(
      (sum, c) => sum + Number(c.feeAmount),
      0
    );
    const totalNet = commissions.reduce(
      (sum, c) => sum + Number(c.netAmount),
      0
    );
    const availableBalance = commissions
      .filter((c) => c.status === "UNPAID" && !c.payoutId)
      .reduce((sum, c) => sum + Number(c.netAmount), 0);
    const totalPaidOut = payouts
      .filter((p) => p.status === "PAID")
      .reduce((sum, p) => sum + Number(p.amount), 0);

    return {
      commissions,
      payouts,
      summary: {
        totalGross,
        totalFees,
        totalNet,
        availableBalance,
        totalPaidOut,
      },
    };
  }

  async requestPayout(user: SessionUser, body: unknown) {
    const parsed = payoutRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException("Invalid payout request", 400);
    }

    const payout = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`payout:${user.id}`}))`;

      const unpaidCommissions = await tx.commission.findMany({
        where: {
          providerId: user.id,
          status: "UNPAID",
          payoutId: null,
        },
      });

      const amount = roundMoney(
        unpaidCommissions.reduce((sum, c) => sum + Number(c.netAmount), 0)
      );
      if (amount <= 0) {
        throw new AuthApiException("No available balance to withdraw.", 400);
      }

      const created = await tx.payout.create({
        data: {
          providerId: user.id,
          amount,
          currency: (process.env.DEFAULT_CURRENCY || "INR").toUpperCase(),
          status: "PENDING",
          method: parsed.data.method,
          accountDetails: parsed.data.accountDetails ?? {},
        },
      });

      const claimed = await tx.commission.updateMany({
        where: {
          id: { in: unpaidCommissions.map((c) => c.id) },
          status: "UNPAID",
          payoutId: null,
        },
        data: { payoutId: created.id },
      });

      if (claimed.count !== unpaidCommissions.length) {
        throw new AuthApiException(
          "Concurrent payout request detected. Please retry.",
          409
        );
      }

      return created;
    });

    return { payout };
  }

  async processPayout(body: unknown) {
    const parsed = payoutPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException("Invalid payout update", 400);
    }

    const { payoutId, status, reference } = parsed.data;

    const { payout, outboxKey } = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.payout.updateMany({
        where: {
          id: payoutId,
          status: { in: ["PENDING", "PROCESSING"] },
        },
        data: {
          status,
          reference: reference || undefined,
          processedAt: new Date(),
        },
      });

      if (claimed.count === 0) {
        throw new AuthApiException(
          "This payout has already been processed or rejected.",
          409
        );
      }

      if (status === "PAID") {
        await tx.commission.updateMany({
          where: { payoutId },
          data: { status: "PAID" },
        });
      } else if (status === "REJECTED") {
        await tx.commission.updateMany({
          where: { payoutId },
          data: { payoutId: null },
        });
      }

      const updatedPayout = await tx.payout.findUniqueOrThrow({
        where: { id: payoutId },
        include: { provider: { select: { email: true, name: true } } },
      });

      const key = `payout:${payoutId}:${status}`;
      await enqueueOutboxEvents(tx, [
        {
          idempotencyKey: key,
          eventType: `PAYOUT_${status}`,
          recipientId: updatedPayout.providerId,
          title:
            status === "PAID" ? "Payout Disbursed" : "Payout Request Rejected",
          body:
            status === "PAID"
              ? `Your payout of ₹${Number(updatedPayout.amount).toFixed(2)} has been marked as PAID.`
              : `Your payout request of ₹${Number(updatedPayout.amount).toFixed(2)} was rejected and balance restored.`,
          notificationType: "PAYOUT",
          link: "/dashboard?tab=wallet",
          metadata: { payoutId, status },
        },
      ]);

      return { payout: updatedPayout, outboxKey: key };
    });

    await dispatchOutboxBestEffort(this.prisma, [outboxKey]);

    if (status === "PAID") {
      const env = loadApiEnv();
      void this.mailService
        .sendEmail({
          to: payout.provider.email,
          subject: "Payout Processed — Crescent",
          title: "Payout Disbursed",
          bodyHtml: `<p>Hi ${payout.provider.name}, your payout of <strong>₹${Number(payout.amount).toFixed(2)}</strong> has been marked as PAID.</p>`,
          cta: {
            label: "View Wallet",
            url: `${env.appUrl}/dashboard?tab=wallet`,
          },
        })
        .catch(() => {});
    }

    return { payout };
  }
}
