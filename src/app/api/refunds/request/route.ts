import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth, AuthError } from "@/lib/auth";

const refundSchema = z.object({
  bookingId: z.string().min(1),
  reason: z.string().min(5, "Please explain the refund reason").max(1000),
});

export async function POST(request: Request) {
  try {
    const user = await requireAuth();
    const body = await request.json();
    const parsed = refundSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid refund request" },
        { status: 400 }
      );
    }

    const booking = await prisma.booking.findUnique({
      where: { id: parsed.data.bookingId },
    });
    if (!booking || booking.customerId !== user.id) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }
    if (booking.paymentStatus !== "PAID") {
      return NextResponse.json(
        { error: "Only paid bookings are eligible for a refund request." },
        { status: 400 }
      );
    }

    const existing = await prisma.refundRequest.findFirst({
      where: {
        bookingId: booking.id,
        status: { in: ["PENDING", "APPROVED", "PROCESSED"] },
      },
    });
    if (existing) {
      return NextResponse.json(
        { error: "A refund request already exists for this booking." },
        { status: 409 }
      );
    }

    const refund = await prisma.refundRequest.create({
      data: {
        bookingId: booking.id,
        userId: user.id,
        amount: booking.totalPrice,
        reason: parsed.data.reason,
      },
    });

    return NextResponse.json({ refund }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to submit refund request" }, { status: 500 });
  }
}
