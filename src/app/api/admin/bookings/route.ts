import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, logAdminAction, toCsv } from "@/lib/admin";
import { AuthError } from "@/lib/auth";
import { buildPaginationMeta, PaginationError, parsePaginationParams } from "@/lib/pagination";
import type { BookingStatus, PaymentStatus, Prisma } from "@prisma/client";

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q")?.trim() || "";
    const status = searchParams.get("status")?.trim() || "";
    const paymentStatus = searchParams.get("paymentStatus")?.trim() || "";
    const dateFrom = searchParams.get("dateFrom") || "";
    const dateTo = searchParams.get("dateTo") || "";
    const exportType = searchParams.get("export");
    const { page, pageSize, skip, take } = parsePaginationParams(searchParams, {
      defaultPageSize: 20,
      maxPageSize: 100,
    });

    const where: Prisma.BookingWhereInput = {};
    if (q) {
      where.OR = [
        { bookingNumber: { contains: q, mode: "insensitive" } },
        { service: { title: { contains: q, mode: "insensitive" } } },
        { customer: { name: { contains: q, mode: "insensitive" } } },
        { provider: { name: { contains: q, mode: "insensitive" } } },
      ];
    }
    if (status) where.status = status as BookingStatus;
    if (paymentStatus) where.paymentStatus = paymentStatus as PaymentStatus;
    if (dateFrom || dateTo) {
      where.startDate = {};
      if (dateFrom) where.startDate.gte = new Date(dateFrom);
      if (dateTo) where.startDate.lte = new Date(`${dateTo}T23:59:59.999Z`);
    }

    if (exportType === "csv") {
      const all = await prisma.booking.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 500,
        include: {
          service: { select: { title: true } },
          customer: { select: { name: true, email: true } },
          provider: { select: { name: true, businessName: true } },
        },
      });
      const csv = toCsv(
        ["Booking #", "Service", "Customer", "Provider", "Date", "Amount", "Platform Fee", "Status", "Payment Status"],
        all.map((b) => [
          b.bookingNumber,
          b.service.title,
          b.customer.name,
          b.provider.businessName || b.provider.name,
          b.startDate.toISOString().slice(0, 10),
          Number(b.totalPrice).toFixed(2),
          Number(b.platformFee).toFixed(2),
          b.status,
          b.paymentStatus,
        ])
      );
      return new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="crescent-bookings.csv"',
        },
      });
    }

    const [bookings, total] = await Promise.all([
      prisma.booking.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take,
        include: {
          service: { select: { id: true, title: true, slug: true } },
          customer: { select: { id: true, name: true, email: true } },
          provider: {
            select: {
              id: true,
              name: true,
              businessName: true,
              staffMembers: { select: { id: true, name: true, role: true } },
            },
          },
          staff: { select: { id: true, name: true, role: true } },
          payments: { select: { id: true, method: true, status: true, amount: true } },
        },
      }),
      prisma.booking.count({ where }),
    ]);

    return NextResponse.json({
      bookings,
      ...buildPaginationMeta(page, pageSize, total),
    });
  } catch (err) {
    if (err instanceof AuthError || err instanceof PaginationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load bookings" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const admin = await requireAdmin();
    const { bookingId, status, cancellationReason, staffId } = await request.json();
    if (!bookingId || (!status && staffId === undefined)) {
      return NextResponse.json({ error: "bookingId and an update field are required" }, { status: 400 });
    }

    const existing = await prisma.booking.findUnique({ where: { id: bookingId } });
    if (!existing) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }

    if (existing.status === "COMPLETED" || existing.status === "CANCELLED") {
      return NextResponse.json(
        { error: "Completed or cancelled bookings cannot be modified." },
        { status: 409 }
      );
    }

    if (
      status &&
      ["CONFIRMED", "IN_PROGRESS", "COMPLETED"].includes(status) &&
      existing.paymentStatus !== "PAID"
    ) {
      return NextResponse.json(
        { error: "Cannot move unpaid booking to confirmed/completed without payment verification." },
        { status: 409 }
      );
    }

    let validStaffId: string | null | undefined = undefined;
    if (staffId !== undefined) {
      if (staffId === null || staffId === "") {
        validStaffId = null;
      } else {
        const staff = await prisma.staffMember.findUnique({ where: { id: staffId } });
        if (!staff || staff.providerId !== existing.providerId) {
          return NextResponse.json(
            { error: "Selected staff member does not belong to this booking's provider." },
            { status: 400 }
          );
        }
        validStaffId = staff.id;
      }
    }

    const updated = await prisma.booking.update({
      where: { id: bookingId },
      data: {
        ...(status ? { status } : {}),
        ...(validStaffId !== undefined ? { staffId: validStaffId } : {}),
        cancellationReason:
          status === "CANCELLED"
            ? cancellationReason || "Cancelled by Admin"
            : existing.cancellationReason,
      },
    });

    await logAdminAction({
      adminId: admin.id,
      action: status ? "UPDATE_BOOKING_STATUS" : "ASSIGN_BOOKING_STAFF",
      entityType: "Booking",
      entityId: bookingId,
      previousValues: { status: existing.status, staffId: existing.staffId },
      newValues: { status: updated.status, staffId: updated.staffId },
      reason: cancellationReason ?? null,
    });

    return NextResponse.json({ booking: updated });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to update booking" }, { status: 500 });
  }
}
