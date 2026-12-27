import { Inject, Injectable } from "@nestjs/common";
import type { PrismaClient } from "@prisma/client";
import { AuthApiException } from "../auth/auth.types";
import { PRISMA_CLIENT } from "../auth/auth.service";
import {
  buildPaginationMeta,
  logAdminAction,
  parsePaginationParams,
  toCsv,
} from "../common/admin";
import { getProviderEntitlementSummary } from "../common/entitlements";

@Injectable()
export class AdminOversightService {
  constructor(@Inject(PRISMA_CLIENT) private readonly prisma: PrismaClient) {}

  async getOverview(range = "30d") {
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
      this.prisma.user.groupBy({
        by: ["role", "isActive"],
        _count: { _all: true },
      }),
      this.prisma.verificationRequest.count({ where: { status: "PENDING" } }),
      this.prisma.service.groupBy({ by: ["status"], _count: { _all: true } }),
      this.prisma.booking.groupBy({
        by: ["status"],
        where: dateFilter,
        _count: { _all: true },
      }),
      this.prisma.user.count({ where: dateFilter }),
      this.prisma.payout.count({ where: { status: "PENDING" } }),
      this.prisma.refundRequest.count({ where: { status: "PENDING" } }),
      this.prisma.booking.groupBy({
        by: ["currency"],
        where: { ...dateFilter, paymentStatus: "PAID" },
        _sum: { totalPrice: true, providerEarnings: true },
      }),
      this.prisma.commission.aggregate({
        where: dateFilter,
        _sum: { feeAmount: true },
      }),
      this.prisma.user.findMany({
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
      this.prisma.service.findMany({
        orderBy: { createdAt: "desc" },
        take: 25,
        include: {
          category: { select: { name: true } },
          provider: { select: { name: true, businessName: true } },
        },
      }),
      this.prisma.booking.findMany({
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
      this.prisma.payment.findMany({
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
      this.prisma.service.findMany({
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
      this.prisma.verificationRequest.findMany({
        where: { status: "PENDING" },
        take: 5,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          documentType: true,
          user: { select: { name: true, email: true, businessName: true } },
        },
      }),
      this.prisma.payout.findMany({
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
      this.prisma.category.findMany({
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      }),
      this.prisma.platformSetting.findMany(),
      since
        ? this.prisma.$queryRaw<
            { date: string; bookings: bigint; revenue: string | number }[]
          >`
            SELECT TO_CHAR(DATE_TRUNC('day', "createdAt"), 'YYYY-MM-DD') AS date,
                   COUNT(*)::bigint AS bookings,
                   COALESCE(SUM(CASE WHEN "paymentStatus" = 'PAID' THEN "totalPrice" ELSE 0 END), 0) AS revenue
            FROM "Booking"
            WHERE "createdAt" >= ${since}
            GROUP BY DATE_TRUNC('day', "createdAt")
            ORDER BY DATE_TRUNC('day', "createdAt") ASC
          `
        : this.prisma.$queryRaw<
            { date: string; bookings: bigint; revenue: string | number }[]
          >`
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
      if (b.status === "PENDING" || b.status === "PAY_TO_CONFIRM") {
        pendingBookings += b._count._all;
      }
    }

    const grossRevenue = revenueByCurrency.reduce(
      (acc, r) => acc + Number(r._sum.totalPrice ?? 0),
      0
    );
    const providerEarnings = revenueByCurrency.reduce(
      (acc, r) => acc + Number(r._sum.providerEarnings ?? 0),
      0
    );

    return {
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
    };
  }

  async getAuditLogs(query: {
    entityType?: string;
    page?: string;
    pageSize?: string;
  }) {
    const { page, pageSize, skip, take } = parsePaginationParams(
      query.page,
      query.pageSize,
      { defaultPageSize: 20, maxPageSize: 100 }
    );

    const where = query.entityType ? { entityType: query.entityType } : {};
    const [logs, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take,
        include: {
          admin: { select: { name: true, email: true } },
        },
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return {
      logs,
      ...buildPaginationMeta(page, pageSize, total),
    };
  }

  async getReports(query: {
    type?: string;
    exportType?: string;
    page?: string;
    pageSize?: string;
  }): Promise<
    | { kind: "csv"; csv: string; filename: string }
    | { kind: "json"; body: Record<string, unknown> }
  > {
    const type = query.type || "admin-earnings";
    const { page, pageSize, skip, take } = parsePaginationParams(
      query.page,
      query.pageSize,
      { defaultPageSize: 20, maxPageSize: 100 }
    );

    if (type === "admin-earnings" || type === "provider-earnings") {
      const isCsv = query.exportType === "csv";
      const [commissions, total, currencyTotals] = await Promise.all([
        this.prisma.commission.findMany({
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: isCsv ? 0 : skip,
          take: isCsv ? 500 : take,
          include: {
            provider: {
              select: { name: true, businessName: true, email: true },
            },
            booking: {
              select: { bookingNumber: true, service: { select: { title: true } } },
            },
          },
        }),
        isCsv ? Promise.resolve(0) : this.prisma.commission.count(),
        this.prisma.commission.groupBy({
          by: ["currency"],
          _sum: { grossAmount: true, feeAmount: true, netAmount: true },
        }),
      ]);

      const rows = commissions.map((c) => ({
        id: c.id,
        bookingNumber: c.booking.bookingNumber,
        service: c.booking.service.title,
        provider: c.provider.businessName || c.provider.name,
        currency: c.currency,
        gross: Number(c.grossAmount),
        rate: Number(c.rate),
        platformFee: Number(c.feeAmount),
        providerNet: Number(c.netAmount),
        status: c.status,
        date: c.createdAt.toISOString().slice(0, 10),
      }));

      if (isCsv) {
        const csv = toCsv(
          [
            "Booking #",
            "Service",
            "Provider",
            "Currency",
            "Gross",
            "Rate %",
            "Platform Fee",
            "Provider Net",
            "Status",
            "Date",
          ],
          rows.map((r) => [
            r.bookingNumber,
            r.service,
            r.provider,
            r.currency,
            r.gross,
            r.rate,
            r.platformFee,
            r.providerNet,
            r.status,
            r.date,
          ])
        );
        return { kind: "csv", csv, filename: `crescent-${type}.csv` };
      }

      return {
        kind: "json",
        body: {
          rows,
          ...buildPaginationMeta(page, pageSize, total),
          currencyTotals: currencyTotals.map((c) => ({
            currency: c.currency,
            gross: Number(c._sum.grossAmount ?? 0),
            platformFee: Number(c._sum.feeAmount ?? 0),
            providerNet: Number(c._sum.netAmount ?? 0),
          })),
        },
      };
    }

    if (type === "provider-sales" || type === "service-sales") {
      const isCsv = query.exportType === "csv";
      const [bookings, total, currencyTotals] = await Promise.all([
        this.prisma.booking.findMany({
          where: { paymentStatus: "PAID" },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: isCsv ? 0 : skip,
          take: isCsv ? 500 : take,
          include: {
            service: { select: { title: true } },
            provider: { select: { name: true, businessName: true } },
            customer: { select: { name: true } },
          },
        }),
        isCsv
          ? Promise.resolve(0)
          : this.prisma.booking.count({ where: { paymentStatus: "PAID" } }),
        this.prisma.booking.groupBy({
          by: ["currency"],
          where: { paymentStatus: "PAID" },
          _sum: { totalPrice: true },
        }),
      ]);

      const rows = bookings.map((b) => ({
        id: b.id,
        bookingNumber: b.bookingNumber,
        service: b.service.title,
        provider: b.provider.businessName || b.provider.name,
        customer: b.customer.name,
        currency: b.currency,
        amount: Number(b.totalPrice),
        status: b.status,
        date: b.createdAt.toISOString().slice(0, 10),
      }));

      if (isCsv) {
        const csv = toCsv(
          [
            "Booking #",
            "Service",
            "Provider",
            "Customer",
            "Currency",
            "Amount",
            "Status",
            "Date",
          ],
          rows.map((r) => [
            r.bookingNumber,
            r.service,
            r.provider,
            r.customer,
            r.currency,
            r.amount,
            r.status,
            r.date,
          ])
        );
        return { kind: "csv", csv, filename: `crescent-${type}.csv` };
      }

      return {
        kind: "json",
        body: {
          rows,
          ...buildPaginationMeta(page, pageSize, total),
          currencyTotals: currencyTotals.map((c) => ({
            currency: c.currency,
            amount: Number(c._sum.totalPrice ?? 0),
          })),
        },
      };
    }

    if (type === "refunds") {
      const [refunds, total] = await Promise.all([
        this.prisma.refundRequest.findMany({
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip,
          take,
          include: { user: { select: { name: true, email: true } } },
        }),
        this.prisma.refundRequest.count(),
      ]);
      return {
        kind: "json",
        body: { rows: refunds, ...buildPaginationMeta(page, pageSize, total) },
      };
    }

    if (type === "registrations") {
      const [users, total] = await Promise.all([
        this.prisma.user.findMany({
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip,
          take,
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            isActive: true,
            createdAt: true,
          },
        }),
        this.prisma.user.count(),
      ]);
      return {
        kind: "json",
        body: { rows: users, ...buildPaginationMeta(page, pageSize, total) },
      };
    }

    throw new AuthApiException("Unknown report type", 400);
  }

  async getProviderDetail(id: string) {
    const provider = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        name: true,
        firstName: true,
        lastName: true,
        phone: true,
        avatarUrl: true,
        role: true,
        bio: true,
        address: true,
        city: true,
        country: true,
        businessName: true,
        isVerifiedProvider: true,
        isActive: true,
        payoutMethod: true,
        walletBalance: true,
        servicePinCodes: true,
        createdAt: true,
        updatedAt: true,
        verificationRequests: {
          orderBy: { createdAt: "desc" },
          take: 10,
        },
        services: {
          orderBy: { createdAt: "desc" },
          include: {
            category: { select: { id: true, name: true, slug: true } },
            _count: { select: { bookings: true, reviews: true } },
          },
        },
        staffMembers: {
          orderBy: { createdAt: "desc" },
          include: {
            _count: { select: { bookings: true } },
          },
        },
        providerBookings: {
          orderBy: { createdAt: "desc" },
          take: 30,
          include: {
            service: { select: { id: true, title: true, slug: true } },
            customer: { select: { id: true, name: true, email: true } },
            staff: { select: { id: true, name: true, role: true } },
          },
        },
        payouts: {
          orderBy: { createdAt: "desc" },
          take: 20,
        },
        walletLedgers: {
          orderBy: { createdAt: "desc" },
          take: 20,
        },
      },
    });

    if (!provider) {
      throw new AuthApiException("Provider not found", 404);
    }

    const [reviews, commissionsAgg, auditLogs, entitlements] = await Promise.all([
      this.prisma.review.findMany({
        where: { service: { providerId: id } },
        orderBy: { createdAt: "desc" },
        take: 20,
        include: {
          author: { select: { id: true, name: true } },
          service: { select: { id: true, title: true } },
        },
      }),
      this.prisma.commission.aggregate({
        where: { providerId: id },
        _sum: { grossAmount: true, feeAmount: true, netAmount: true },
        _count: { _all: true },
      }),
      this.prisma.auditLog.findMany({
        where: { entityId: id },
        orderBy: { createdAt: "desc" },
        take: 20,
        include: {
          admin: { select: { id: true, name: true, email: true } },
        },
      }),
      getProviderEntitlementSummary(this.prisma, id),
    ]);

    return {
      provider,
      reviews,
      entitlements,
      financialSummary: {
        grossAmount: Number(commissionsAgg._sum.grossAmount ?? 0),
        feeAmount: Number(commissionsAgg._sum.feeAmount ?? 0),
        netAmount: Number(commissionsAgg._sum.netAmount ?? 0),
        commissionCount: commissionsAgg._count._all,
      },
      auditLogs,
    };
  }

  async listAbuseReports(query: { page?: string; pageSize?: string }) {
    const { page, pageSize, skip, take } = parsePaginationParams(
      query.page,
      query.pageSize,
      { defaultPageSize: 20, maxPageSize: 100 }
    );
    const [reports, total] = await Promise.all([
      this.prisma.abuseReport.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take,
        include: {
          reporter: { select: { name: true, email: true } },
        },
      }),
      this.prisma.abuseReport.count(),
    ]);

    return { reports, ...buildPaginationMeta(page, pageSize, total) };
  }

  async updateAbuseReport(
    adminId: string,
    body: { id?: string; status?: string; adminNotes?: string } | undefined
  ) {
    const id = body?.id;
    const status = body?.status;
    if (
      !id ||
      !status ||
      !["OPEN", "UNDER_REVIEW", "RESOLVED", "DISMISSED"].includes(status)
    ) {
      throw new AuthApiException("Invalid abuse report status", 400);
    }

    const updated = await this.prisma.abuseReport.update({
      where: { id },
      data: {
        status: status as "OPEN" | "UNDER_REVIEW" | "RESOLVED" | "DISMISSED",
        adminNotes: body?.adminNotes ?? undefined,
        resolvedBy: ["RESOLVED", "DISMISSED"].includes(status) ? adminId : null,
        resolvedAt: ["RESOLVED", "DISMISSED"].includes(status)
          ? new Date()
          : null,
      },
    });

    await logAdminAction(this.prisma, {
      adminId,
      action: `ABUSE_REPORT_${status}`,
      entityType: "AbuseReport",
      entityId: id,
      newValues: { status, adminNotes: body?.adminNotes },
    });

    return { report: updated };
  }
}
