import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole, AuthError } from "@/lib/auth";

export async function GET(request: Request) {
  try {
    await requireRole(["ADMIN", "SUPER_ADMIN"]);
    const { searchParams } = new URL(request.url);
    const range = searchParams.get("range") || "30d";

    let since: Date | undefined;
    const now = new Date();
    if (range === "7d") {
      since = new Date(now.getTime() - 7 * 86_400_000);
    } else if (range === "30d") {
      since = new Date(now.getTime() - 30 * 86_400_000);
    } else if (range === "90d") {
      since = new Date(now.getTime() - 90 * 86_400_000);
    }

    const dateFilter = since ? { createdAt: { gte: since } } : {};

    const [
      totalUsers,
      totalCustomers,
      totalProviders,
      activeProviders,
      pendingVerifications,
      totalServices,
      pendingServices,
      totalBookings,
      completedBookings,
      cancelledBookings,
      pendingBookings,
      newRegistrations,
      pendingPayoutsCount,
      pendingRefundsCount,
      revenueAgg,
      feeAgg,
      recentUsers,
      recentServices,
      recentBookings,
      recentTransactions,
      pendingServicesList,
      pendingVerificationsList,
      pendingPayoutsList,
      categories,
      settings,
      bookingsForSeries,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { role: "CUSTOMER" } }),
      prisma.user.count({ where: { role: "PROVIDER" } }),
      prisma.user.count({ where: { role: "PROVIDER", isActive: true } }),
      prisma.verificationRequest.count({ where: { status: "PENDING" } }),
      prisma.service.count(),
      prisma.service.count({ where: { status: "PENDING" } }),
      prisma.booking.count({ where: dateFilter }),
      prisma.booking.count({ where: { ...dateFilter, status: "COMPLETED" } }),
      prisma.booking.count({ where: { ...dateFilter, status: "CANCELLED" } }),
      prisma.booking.count({ where: { ...dateFilter, status: { in: ["PENDING", "PAY_TO_CONFIRM"] } } }),
      prisma.user.count({ where: dateFilter }),
      prisma.payout.count({ where: { status: "PENDING" } }),
      prisma.refundRequest.count({ where: { status: "PENDING" } }),
      prisma.booking.aggregate({
        where: { ...dateFilter, paymentStatus: "PAID" },
        _sum: { totalPrice: true, providerEarnings: true },
      }),
      prisma.commission.aggregate({
        where: dateFilter,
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
      prisma.booking.findMany({
        orderBy: { createdAt: "desc" },
        take: 8,
        select: {
          id: true,
          bookingNumber: true,
          status: true,
          paymentStatus: true,
          totalPrice: true,
          createdAt: true,
          service: { select: { title: true } },
          customer: { select: { name: true } },
          provider: { select: { name: true, businessName: true } },
        },
      }),
      prisma.payment.findMany({
        orderBy: { createdAt: "desc" },
        take: 8,
        select: {
          id: true,
          amount: true,
          currency: true,
          status: true,
          method: true,
          createdAt: true,
          user: { select: { name: true, email: true } },
          booking: { select: { bookingNumber: true } },
        },
      }),
      prisma.service.findMany({
        where: { status: "PENDING" },
        take: 5,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          title: true,
          price: true,
          provider: { select: { name: true, businessName: true } },
        },
      }),
      prisma.verificationRequest.findMany({
        where: { status: "PENDING" },
        take: 5,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          documentType: true,
          user: { select: { name: true, email: true, businessName: true } },
        },
      }),
      prisma.payout.findMany({
        where: { status: "PENDING" },
        take: 5,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          amount: true,
          method: true,
          provider: { select: { name: true, businessName: true } },
        },
      }),
      prisma.category.findMany({
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      }),
      prisma.platformSetting.findMany(),
      prisma.booking.findMany({
        where: since ? { createdAt: { gte: since } } : undefined,
        select: { createdAt: true, totalPrice: true, paymentStatus: true },
        orderBy: { createdAt: "asc" },
      }),
    ]);

    const dailyMap = new Map<string, { date: string; bookings: number; revenue: number }>();
    for (const b of bookingsForSeries) {
      const key = b.createdAt.toISOString().slice(0, 10);
      const entry = dailyMap.get(key) || { date: key, bookings: 0, revenue: 0 };
      entry.bookings += 1;
      if (b.paymentStatus === "PAID") {
        entry.revenue += Number(b.totalPrice);
      }
      dailyMap.set(key, entry);
    }

    return NextResponse.json({
      metrics: {
        totalUsers,
        totalCustomers,
        totalProviders,
        activeProviders,
        pendingVerifications,
        totalServices,
        pendingServices,
        totalBookings,
        completedBookings,
        cancelledBookings,
        pendingBookings,
        newRegistrations,
        pendingPayouts: pendingPayoutsCount,
        pendingRefunds: pendingRefundsCount,
        grossRevenue: Number(revenueAgg._sum.totalPrice ?? 0),
        providerEarnings: Number(revenueAgg._sum.providerEarnings ?? 0),
        platformCommissions: Number(feeAgg._sum.feeAmount ?? 0),
      },
      users: recentUsers,
      services: recentServices,
      recentBookings,
      recentTransactions,
      pendingQueue: {
        services: pendingServicesList,
        verifications: pendingVerificationsList,
        payouts: pendingPayoutsList,
      },
      activitySeries: Array.from(dailyMap.values()).slice(-14),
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
