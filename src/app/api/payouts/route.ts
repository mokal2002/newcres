import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, requireRole, AuthError } from "@/lib/auth";
import { payoutRequestSchema } from "@/lib/validations";

export async function GET(request: Request) {
  try {
    const user = await requireAuth();
    const { searchParams } = new URL(request.url);
    const scope = searchParams.get("scope");

    const isAdminAll = user.role === "ADMIN" && scope === "all";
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
    const user = await requireRole(["PROVIDER", "ADMIN"]);
    const body = await request.json();
    const parsed = payoutRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid payout request" }, { status: 400 });
    }

    const unpaidCommissions = await prisma.commission.findMany({
      where: {
        providerId: user.id,
        status: "UNPAID",
        payoutId: null,
      },
    });

    const amount = unpaidCommissions.reduce((sum, c) => sum + Number(c.netAmount), 0);
    if (amount <= 0) {
      return NextResponse.json(
        { error: "No available balance to withdraw." },
        { status: 400 }
      );
    }

    const payout = await prisma.payout.create({
      data: {
        providerId: user.id,
        amount,
        currency: "GBP",
        status: "PENDING",
        method: parsed.data.method,
        accountDetails: parsed.data.accountDetails ?? {},
      },
    });

    await prisma.commission.updateMany({
      where: { id: { in: unpaidCommissions.map((c) => c.id) } },
      data: { payoutId: payout.id },
    });

    return NextResponse.json({ payout }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Payout request failed" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    await requireRole(["ADMIN"]);
    const { payoutId, status, reference } = (await request.json()) as {
      payoutId: string;
      status: "PAID" | "REJECTED";
      reference?: string;
    };

    const payout = await prisma.payout.update({
      where: { id: payoutId },
      data: {
        status,
        reference: reference || undefined,
        processedAt: new Date(),
      },
    });

    if (status === "PAID") {
      await prisma.commission.updateMany({
        where: { payoutId },
        data: { status: "PAID" },
      });
    } else if (status === "REJECTED") {
      await prisma.commission.updateMany({
        where: { payoutId },
        data: { payoutId: null },
      });
    }

    return NextResponse.json({ payout });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to process payout" }, { status: 500 });
  }
}
