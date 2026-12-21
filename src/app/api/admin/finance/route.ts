import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireSuperAdmin, logAdminAction, toCsv } from "@/lib/admin";
import { AuthError } from "@/lib/auth";

const walletAdjustSchema = z.object({
  userId: z.string().min(1),
  type: z.enum(["CREDIT", "DEBIT"]),
  amount: z.coerce.number().positive().max(100000),
  reason: z.string().min(4, "Reason is required for ledger audit").max(500),
});

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const { searchParams } = new URL(request.url);
    const view = searchParams.get("view") || "transactions";
    const exportType = searchParams.get("export");

    if (view === "transactions" || view === "bank-transfers" || view === "cod") {
      const where =
        view === "bank-transfers"
          ? { method: "BANK_TRANSFER" }
          : view === "cod"
            ? { method: "CASH_ON_DELIVERY" }
            : {};

      const payments = await prisma.payment.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 100,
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

      if (exportType === "csv") {
        const csv = toCsv(
          ["Payment ID", "Booking #", "User", "Method", "Amount", "Currency", "Status", "Date"],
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
        return new NextResponse(csv, {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="crescent-${view}.csv"`,
          },
        });
      }

      return NextResponse.json({ payments });
    }

    if (view === "wallets") {
      const [users, ledgers] = await Promise.all([
        prisma.user.findMany({
          orderBy: { walletBalance: "desc" },
          take: 100,
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            businessName: true,
            walletBalance: true,
          },
        }),
        prisma.walletLedger.findMany({
          orderBy: { createdAt: "desc" },
          take: 50,
          include: {
            user: { select: { name: true, email: true, role: true } },
          },
        }),
      ]);
      return NextResponse.json({ users, ledgers });
    }

    if (view === "payouts") {
      const payouts = await prisma.payout.findMany({
        orderBy: { createdAt: "desc" },
        take: 100,
        include: {
          provider: { select: { id: true, name: true, email: true, businessName: true } },
        },
      });
      return NextResponse.json({ payouts });
    }

    return NextResponse.json({ error: "Unknown finance view" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load finance data" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const admin = await requireSuperAdmin();
    const body = await request.json();
    const parsed = walletAdjustSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid ledger adjustment" },
        { status: 400 }
      );
    }

    const { userId, type, amount, reason } = parsed.data;
    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user) throw new Error("USER_NOT_FOUND");
      const current = Number(user.walletBalance);
      const nextBalance = type === "CREDIT" ? current + amount : current - amount;
      if (nextBalance < 0) throw new Error("INSUFFICIENT_BALANCE");

      await tx.user.update({
        where: { id: userId },
        data: { walletBalance: nextBalance },
      });

      const entry = await tx.walletLedger.create({
        data: {
          userId,
          type,
          amount,
          balanceAfter: nextBalance,
          reason,
          createdBy: admin.id,
        },
      });
      return entry;
    });

    await logAdminAction({
      adminId: admin.id,
      action: `WALLET_${type}`,
      entityType: "WalletLedger",
      entityId: result.id,
      newValues: { userId, amount, balanceAfter: Number(result.balanceAfter) },
      reason,
    });

    return NextResponse.json({ ledger: result }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    const msg = err instanceof Error ? err.message : "";
    if (msg === "INSUFFICIENT_BALANCE") {
      return NextResponse.json({ error: "Wallet balance cannot go negative" }, { status: 409 });
    }
    if (msg === "USER_NOT_FOUND") {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }
    return NextResponse.json({ error: "Wallet adjustment failed" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const admin = await requireAdmin();
    const body = await request.json();

    if (body.paymentId) {
      const { paymentId, status } = body;
      if (!["PAID", "FAILED"].includes(status)) {
        return NextResponse.json({ error: "Invalid payment verification status" }, { status: 400 });
      }
      const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
      if (!payment) return NextResponse.json({ error: "Payment not found" }, { status: 404 });

      const updated = await prisma.$transaction(async (tx) => {
        const p = await tx.payment.update({
          where: { id: paymentId },
          data: { status },
        });
        if (status === "PAID") {
          await tx.booking.update({
            where: { id: payment.bookingId },
            data: { paymentStatus: "PAID", status: "CONFIRMED" },
          });
        }
        return p;
      });

      await logAdminAction({
        adminId: admin.id,
        action: `VERIFY_PAYMENT_${status}`,
        entityType: "Payment",
        entityId: paymentId,
        newValues: { status },
      });

      return NextResponse.json({ payment: updated });
    }

    if (body.payoutId) {
      const { payoutId, status, reference } = body;
      if (!["PAID", "REJECTED"].includes(status)) {
        return NextResponse.json({ error: "Invalid payout status" }, { status: 400 });
      }
      if (status === "PAID" && !reference?.trim()) {
        return NextResponse.json(
          { error: "Transfer reference is required before marking a payout as PAID" },
          { status: 400 }
        );
      }
      const updated = await prisma.$transaction(async (tx) => {
        const claimed = await tx.payout.updateMany({
          where: { id: payoutId, status: "PENDING" },
          data: {
            status,
            reference: reference || undefined,
            processedAt: new Date(),
          },
        });
        if (claimed.count === 0) throw new Error("PAYOUT_ALREADY_PROCESSED");
        const p = await tx.payout.findUnique({ where: { id: payoutId } });
        if (status === "PAID") {
          await tx.commission.updateMany({
            where: { payoutId },
            data: { status: "PAID" },
          });
        } else if (status === "REJECTED") {
          await tx.commission.updateMany({
            where: { payoutId },
            data: { status: "UNPAID", payoutId: null },
          });
        }
        return p;
      });

      await logAdminAction({
        adminId: admin.id,
        action: `PAYOUT_${status}`,
        entityType: "Payout",
        entityId: payoutId,
        newValues: { status, reference },
      });

      return NextResponse.json({ payout: updated });
    }

    return NextResponse.json({ error: "Missing paymentId or payoutId" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof Error && err.message === "PAYOUT_ALREADY_PROCESSED") {
      return NextResponse.json({ error: "Payout has already been processed" }, { status: 409 });
    }
    return NextResponse.json({ error: "Finance update failed" }, { status: 500 });
  }
}
