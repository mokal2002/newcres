import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, requireRole, AuthError } from "@/lib/auth";
import { payoutRequestSchema } from "@/lib/validations";
import { sendEmail } from "@/lib/email";
import { env } from "@/lib/env";
import { roundMoney } from "@/lib/scheduling";
import { dispatchOutboxBestEffort, enqueueOutboxEvents } from "@/lib/notifications-outbox";

export async function GET(request: Request) {
  try {
    const user = await requireAuth();
    const { searchParams } = new URL(request.url);
    const scope = searchParams.get("scope");

    const isAdminAll = (user.role === "ADMIN" || user.role === "SUPER_ADMIN") && scope === "all";
    const where = isAdminAll ? {} : { providerId: user.id };

    const [commissions, payouts] = await Promise.all([
      prisma.commission.findMany({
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
      prisma.payout.findMany({
        where,
        orderBy: { createdAt: "desc" },
        include: {
          provider: { select: { id: true, name: true, businessName: true, email: true } },
        },
      }),
    ]);

    const totalGross = commissions.reduce((sum, c) => sum + Number(c.grossAmount), 0);
    const totalFees = commissions.reduce((sum, c) => sum + Number(c.feeAmount), 0);
    const totalNet = commissions.reduce((sum, c) => sum + Number(c.netAmount), 0);
    const availableBalance = commissions
      .filter((c) => c.status === "UNPAID" && !c.payoutId)
      .reduce((sum, c) => sum + Number(c.netAmount), 0);
    const totalPaidOut = payouts
      .filter((p) => p.status === "PAID")
      .reduce((sum, p) => sum + Number(p.amount), 0);

    return NextResponse.json({
      commissions,
      payouts,
      summary: {
        totalGross,
        totalFees,
        totalNet,
        availableBalance,
        totalPaidOut,
      },
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to fetch wallet" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole(["PROVIDER", "ADMIN", "SUPER_ADMIN"]);
    const body = await request.json();
    const parsed = payoutRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid payout request" }, { status: 400 });
    }

    const payout = await prisma.$transaction(async (tx) => {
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
        throw new Error("NO_AVAILABLE_BALANCE");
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
        throw new Error("PAYOUT_CONFLICT");
      }

      return created;
    });

    return NextResponse.json({ payout }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof Error && err.message === "NO_AVAILABLE_BALANCE") {
      return NextResponse.json(
        { error: "No available balance to withdraw." },
        { status: 400 }
      );
    }
    if (err instanceof Error && err.message === "PAYOUT_CONFLICT") {
      return NextResponse.json(
        { error: "Concurrent payout request detected. Please retry." },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: "Payout request failed" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    await requireRole(["ADMIN", "SUPER_ADMIN"]);
    const { payoutId, status, reference } = (await request.json()) as {
      payoutId: string;
      status: "PAID" | "REJECTED";
      reference?: string;
    };

    if (!payoutId || !["PAID", "REJECTED"].includes(status)) {
      return NextResponse.json({ error: "Invalid payout update" }, { status: 400 });
    }

    const { payout, outboxKey } = await prisma.$transaction(async (tx) => {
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
        throw new Error("PAYOUT_ALREADY_FINALIZED");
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
          title: status === "PAID" ? "Payout Disbursed" : "Payout Request Rejected",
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

    await dispatchOutboxBestEffort([outboxKey]);

    if (status === "PAID") {
      void sendEmail({
        to: payout.provider.email,
        subject: "Payout Processed — Crescent",
        title: "Payout Disbursed",
        bodyHtml: `<p>Hi ${payout.provider.name}, your payout of <strong>₹${Number(payout.amount).toFixed(2)}</strong> has been marked as PAID.</p>`,
        cta: { label: "View Wallet", url: `${env.APP_URL}/dashboard?tab=wallet` },
      }).catch(() => {});
    }

    return NextResponse.json({ payout });
  } catch (err) {
    if (err instanceof Error && err.message === "PAYOUT_ALREADY_FINALIZED") {
      return NextResponse.json(
        { error: "This payout has already been processed or rejected." },
        { status: 409 }
      );
    }
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to process payout" }, { status: 500 });
  }
}
