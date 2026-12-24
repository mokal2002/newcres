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
      userGroups,
      pendingVerifications,
      serviceGroups,
      bookingGroups,
      newRegistrations,
      pendingPayoutsCount,
      pendingRefundsCount,
      revenueByCurrency,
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
      dailySeriesRows,
    ] = await Promise.all([
      prisma.user.groupBy({ by: ["role", "isActive"], _count: { _all: true } }),
      prisma.verificationRequest.count({ where: { status: "PENDING" } }),
      prisma.service.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.booking.groupBy({ by: ["status"], where: dateFilter, _count: { _all: true } }),
      prisma.user.count({ where: dateFilter }),
      prisma.payout.count({ where: { status: "PENDING" } }),
      prisma.refundRequest.count({ where: { status: "PENDING" } }),
      prisma.booking.groupBy({
        by: ["currency"],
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
      since
        ? prisma.$queryRaw<{ date: string; bookings: bigint; revenue: string | number }[]>`
            SELECT TO_CHAR(DATE_TRUNC('day', "createdAt"), 'YYYY-MM-DD') AS date,
                   COUNT(*)::bigint AS bookings,
                   COALESCE(SUM(CASE WHEN "paymentStatus" = 'PAID' THEN "totalPrice" ELSE 0 END), 0) AS revenue
            FROM "Booking"
            WHERE "createdAt" >= ${since}
            GROUP BY DATE_TRUNC('day', "createdAt")
            ORDER BY DATE_TRUNC('day', "createdAt") ASC
          `
        : prisma.$queryRaw<{ date: string; bookings: bigint; revenue: string | number }[]>`
            SELECT TO_CHAR(DATE_TRUNC('day', "createdAt"), 'YYYY-MM-DD') AS date,
                   COUNT(*)::bigint AS bookings,
                   COALESCE(SUM(CASE WHEN "paymentStatus" = 'PAID' THEN "totalPrice" ELSE 0 END), 0) AS revenue
            FROM "Booking"
            GROUP BY DATE_TRUNC('day', "createdAt")
            ORDER BY DATE_TRUNC('day', "createdAt") ASC
          `,
    ]);

    let totalUsers = 0;
    let totalCustomers = 0;
    let totalProviders = 0;
    let activeProviders = 0;
    for (const g of userGroups) {
      totalUsers += g._count._all;
      if (g.role === "CUSTOMER") totalCustomers += g._count._all;
      if (g.role === "PROVIDER") {
        totalProviders += g._count._all;
        if (g.isActive) activeProviders += g._count._all;
      }
    }

    let totalServices = 0;
    let pendingServices = 0;
    for (const s of serviceGroups) {
      totalServices += s._count._all;
      if (s.status === "PENDING") pendingServices += s._count._all;
    }

    let totalBookings = 0;
    let completedBookings = 0;
    let cancelledBookings = 0;
    let pendingBookings = 0;
    for (const b of bookingGroups) {
      totalBookings += b._count._all;
      if (b.status === "COMPLETED") completedBookings += b._count._all;
      if (b.status === "CANCELLED") cancelledBookings += b._count._all;
      if (b.status === "PENDING" || b.status === "PAY_TO_CONFIRM") pendingBookings += b._count._all;
    }

    const grossRevenue = revenueByCurrency.reduce((acc, r) => acc + Number(r._sum.totalPrice ?? 0), 0);
    const providerEarnings = revenueByCurrency.reduce((acc, r) => acc + Number(r._sum.providerEarnings ?? 0), 0);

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
        grossRevenue,
        providerEarnings,
        platformCommissions: Number(feeAgg._sum.feeAmount ?? 0),
        revenueByCurrency: revenueByCurrency.map((r) => ({
          currency: r.currency,
          grossRevenue: Number(r._sum.totalPrice ?? 0),
          providerEarnings: Number(r._sum.providerEarnings ?? 0),
        })),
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
      activitySeries: dailySeriesRows
        .map((r) => ({
          date: r.date,
          bookings: Number(r.bookings),
          revenue: Number(r.revenue),
        }))
        .slice(-14),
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
