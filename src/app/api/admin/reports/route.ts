import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, toCsv } from "@/lib/admin";
import { AuthError } from "@/lib/auth";
import { buildPaginationMeta, PaginationError, parsePaginationParams } from "@/lib/pagination";

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type") || "admin-earnings";
    const exportType = searchParams.get("export");
    const { page, pageSize, skip, take } = parsePaginationParams(searchParams, {
      defaultPageSize: 20,
      maxPageSize: 100,
    });

    if (type === "admin-earnings" || type === "provider-earnings") {
      const isCsv = exportType === "csv";
      const [commissions, total, currencyTotals] = await Promise.all([
        prisma.commission.findMany({
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: isCsv ? 0 : skip,
          take: isCsv ? 500 : take,
          include: {
            provider: { select: { name: true, businessName: true, email: true } },
            booking: { select: { bookingNumber: true, service: { select: { title: true } } } },
          },
        }),
        isCsv ? Promise.resolve(0) : prisma.commission.count(),
        prisma.commission.groupBy({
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
          ["Booking #", "Service", "Provider", "Currency", "Gross", "Rate %", "Platform Fee", "Provider Net", "Status", "Date"],
          rows.map((r) => [r.bookingNumber, r.service, r.provider, r.currency, r.gross, r.rate, r.platformFee, r.providerNet, r.status, r.date])
        );
        return new NextResponse(csv, {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="crescent-${type}.csv"`,
          },
        });
      }
      return NextResponse.json({
        rows,
        ...buildPaginationMeta(page, pageSize, total),
        currencyTotals: currencyTotals.map((c) => ({
          currency: c.currency,
          gross: Number(c._sum.grossAmount ?? 0),
          platformFee: Number(c._sum.feeAmount ?? 0),
          providerNet: Number(c._sum.netAmount ?? 0),
        })),
      });
    }

    if (type === "provider-sales" || type === "service-sales") {
      const isCsv = exportType === "csv";
      const [bookings, total, currencyTotals] = await Promise.all([
        prisma.booking.findMany({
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
        isCsv ? Promise.resolve(0) : prisma.booking.count({ where: { paymentStatus: "PAID" } }),
        prisma.booking.groupBy({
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
          ["Booking #", "Service", "Provider", "Customer", "Currency", "Amount", "Status", "Date"],
          rows.map((r) => [r.bookingNumber, r.service, r.provider, r.customer, r.currency, r.amount, r.status, r.date])
        );
        return new NextResponse(csv, {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="crescent-${type}.csv"`,
          },
        });
      }
      return NextResponse.json({
        rows,
        ...buildPaginationMeta(page, pageSize, total),
        currencyTotals: currencyTotals.map((c) => ({
          currency: c.currency,
          amount: Number(c._sum.totalPrice ?? 0),
        })),
      });
    }

    if (type === "refunds") {
      const [refunds, total] = await Promise.all([
        prisma.refundRequest.findMany({
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip,
          take,
          include: { user: { select: { name: true, email: true } } },
        }),
        prisma.refundRequest.count(),
      ]);
      return NextResponse.json({ rows: refunds, ...buildPaginationMeta(page, pageSize, total) });
    }

    if (type === "registrations") {
      const [users, total] = await Promise.all([
        prisma.user.findMany({
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip,
          take,
          select: { id: true, name: true, email: true, role: true, isActive: true, createdAt: true },
        }),
        prisma.user.count(),
      ]);
      return NextResponse.json({ rows: users, ...buildPaginationMeta(page, pageSize, total) });
    }

    return NextResponse.json({ error: "Unknown report type" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError || err instanceof PaginationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to generate report" }, { status: 500 });
  }
}
