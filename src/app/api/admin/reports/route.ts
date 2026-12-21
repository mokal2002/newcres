import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, toCsv } from "@/lib/admin";
import { AuthError } from "@/lib/auth";

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type") || "admin-earnings";
    const exportType = searchParams.get("export");

    if (type === "admin-earnings" || type === "provider-earnings") {
      const commissions = await prisma.commission.findMany({
        orderBy: { createdAt: "desc" },
        take: 200,
        include: {
          provider: { select: { name: true, businessName: true, email: true } },
          booking: { select: { bookingNumber: true, service: { select: { title: true } } } },
        },
      });
      const rows = commissions.map((c) => ({
        id: c.id,
        bookingNumber: c.booking.bookingNumber,
        service: c.booking.service.title,
        provider: c.provider.businessName || c.provider.name,
        gross: Number(c.grossAmount),
        rate: Number(c.rate),
        platformFee: Number(c.feeAmount),
        providerNet: Number(c.netAmount),
        status: c.status,
        date: c.createdAt.toISOString().slice(0, 10),
      }));

      if (exportType === "csv") {
        const csv = toCsv(
          ["Booking #", "Service", "Provider", "Gross", "Rate %", "Platform Fee", "Provider Net", "Status", "Date"],
          rows.map((r) => [r.bookingNumber, r.service, r.provider, r.gross, r.rate, r.platformFee, r.providerNet, r.status, r.date])
        );
        return new NextResponse(csv, {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="crescent-${type}.csv"`,
          },
        });
      }
      return NextResponse.json({ rows });
    }

    if (type === "provider-sales" || type === "service-sales") {
      const bookings = await prisma.booking.findMany({
        where: { paymentStatus: "PAID" },
        orderBy: { createdAt: "desc" },
        take: 200,
        include: {
          service: { select: { title: true } },
          provider: { select: { name: true, businessName: true } },
          customer: { select: { name: true } },
        },
      });
      const rows = bookings.map((b) => ({
        id: b.id,
        bookingNumber: b.bookingNumber,
        service: b.service.title,
        provider: b.provider.businessName || b.provider.name,
        customer: b.customer.name,
        amount: Number(b.totalPrice),
        status: b.status,
        date: b.createdAt.toISOString().slice(0, 10),
      }));
      if (exportType === "csv") {
        const csv = toCsv(
          ["Booking #", "Service", "Provider", "Customer", "Amount", "Status", "Date"],
          rows.map((r) => [r.bookingNumber, r.service, r.provider, r.customer, r.amount, r.status, r.date])
        );
        return new NextResponse(csv, {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="crescent-${type}.csv"`,
          },
        });
      }
      return NextResponse.json({ rows });
    }

    if (type === "refunds") {
      const refunds = await prisma.refundRequest.findMany({
        orderBy: { createdAt: "desc" },
        include: { user: { select: { name: true, email: true } } },
      });
      return NextResponse.json({ rows: refunds });
    }

    if (type === "registrations") {
      const users = await prisma.user.findMany({
        orderBy: { createdAt: "desc" },
        take: 200,
        select: { id: true, name: true, email: true, role: true, isActive: true, createdAt: true },
      });
      return NextResponse.json({ rows: users });
    }

    return NextResponse.json({ error: "Unknown report type" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load report" }, { status: 500 });
  }
}
