import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole, AuthError } from "@/lib/auth";

export async function GET() {
  try {
    await requireRole(["ADMIN"]);

    const [
      totalUsers,
      totalProviders,
      totalServices,
      totalBookings,
      revenueAgg,
      feeAgg,
      recentUsers,
      recentServices,
      categories,
      settings,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { role: "PROVIDER" } }),
      prisma.service.count(),
      prisma.booking.count(),
      prisma.booking.aggregate({
        where: { paymentStatus: "PAID" },
        _sum: { totalPrice: true },
      }),
      prisma.commission.aggregate({
        _sum: { feeAmount: true },
      }),
      prisma.user.findMany({
        orderBy: { createdAt: "desc" },
        take: 25,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          businessName: true,
          isVerifiedProvider: true,
          isActive: true,
          createdAt: true,
        },
      }),
      prisma.service.findMany({
        orderBy: { createdAt: "desc" },
        take: 25,
        include: {
          category: { select: { name: true } },
          provider: { select: { name: true, businessName: true } },
        },
      }),
      prisma.category.findMany({
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      }),
      prisma.platformSetting.findMany(),
    ]);

    return NextResponse.json({
      metrics: {
        totalUsers,
        totalProviders,
        totalServices,
        totalBookings,
        grossRevenue: Number(revenueAgg._sum.totalPrice ?? 0),
        platformCommissions: Number(feeAgg._sum.feeAmount ?? 0),
      },
      users: recentUsers,
      services: recentServices,
      categories,
      settings: Object.fromEntries(settings.map((s) => [s.key, s.value])),
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load admin overview" }, { status: 500 });
  }
}
