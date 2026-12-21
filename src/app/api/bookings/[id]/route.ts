import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, AuthError } from "@/lib/auth";
import { bookingStatusSchema } from "@/lib/validations";
import { sendEmail } from "@/lib/email";
import { env } from "@/lib/env";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth();
    const { id } = await params;
    const body = await request.json();
    const parsed = bookingStatusSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid status update" },
        { status: 400 }
      );
    }

    const booking = await prisma.booking.findUnique({
      where: { id },
      include: {
        service: { select: { title: true } },
        customer: { select: { email: true, name: true } },
      },
    });

    if (!booking) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }

    const isCustomer = booking.customerId === user.id;
    const isProvider = booking.providerId === user.id;
    const isAdmin = user.role === "ADMIN";
    const isAssignedStaff =
      user.role === "STAFF" &&
      booking.staffId !== null &&
      Boolean(
        await prisma.staffMember.findFirst({
          where: { id: booking.staffId, userId: user.id },
          select: { id: true },
        })
      );

    if (!isCustomer && !isProvider && !isAdmin && !isAssignedStaff) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const rawNextStatus = parsed.data.status;
    const nextStatus =
      rawNextStatus === "APPROVED" && booking.paymentStatus !== "PAID"
        ? "PAY_TO_CONFIRM"
        : rawNextStatus;

    if (isAssignedStaff && !isProvider && !isAdmin && !["IN_PROGRESS", "COMPLETED"].includes(nextStatus)) {
      return NextResponse.json(
        { error: "Staff can only update assigned bookings to IN_PROGRESS or COMPLETED." },
        { status: 403 }
      );
    }

    // Role checks for transitions
    if (isCustomer && !isProvider && !isAdmin && nextStatus !== "CANCELLED") {
      return NextResponse.json(
        { error: "Customers can only cancel their bookings." },
        { status: 403 }
      );
    }

    const updated = await prisma.booking.update({
      where: { id },
      data: {
        status: nextStatus,
        cancellationReason: parsed.data.cancellationReason,
        staffId: parsed.data.staffId ?? booking.staffId,
        ...(nextStatus === "PAID" || nextStatus === "COMPLETED"
          ? { paymentStatus: "PAID" }
          : {}),
      },
    });

    // Ensure commission record exists when booking is PAID or COMPLETED
    if (nextStatus === "PAID" || nextStatus === "COMPLETED") {
      const gross = Number(booking.totalPrice);
      const fee = Number(booking.platformFee);
      const net = Number(booking.providerEarnings);
      const rate = gross > 0 ? Number(((fee / gross) * 100).toFixed(2)) : 10;

      await prisma.commission.upsert({
        where: { bookingId: booking.id },
        create: {
          bookingId: booking.id,
          providerId: booking.providerId,
          grossAmount: gross,
          rate,
          feeAmount: fee,
          netAmount: net,
          status: "UNPAID",
        },
        update: {},
      });
    }

    const notifyUserId = isCustomer ? booking.providerId : booking.customerId;
    await prisma.notification.create({
      data: {
        userId: notifyUserId,
        title: `Booking ${nextStatus.replaceAll("_", " ")}`,
        body: `Booking ${booking.bookingNumber} (${booking.service.title}) is now ${nextStatus}.`,
        type: "BOOKING",
        link: "/dashboard?tab=bookings",
      },
    });

    void sendEmail({
      to: booking.customer.email,
      subject: `Booking Update (${nextStatus}) — ${booking.bookingNumber}`,
      title: "Booking Status Updated",
      bodyHtml: `<p>Hi ${booking.customer.name}, your booking <strong>${booking.bookingNumber}</strong> (${booking.service.title}) is now <strong>${nextStatus.replaceAll("_", " ")}</strong>.</p>`,
      cta: { label: "View Booking", url: `${env.APP_URL}/dashboard?tab=bookings` },
    }).catch(() => {});

    return NextResponse.json({ booking: updated });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("PATCH /api/bookings/[id] error:", err);
    return NextResponse.json({ error: "Failed to update booking" }, { status: 500 });
  }
}
