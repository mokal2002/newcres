import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, AuthError } from "@/lib/auth";
import { reviewCreateSchema } from "@/lib/validations";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const serviceId = searchParams.get("serviceId");
    const providerId = searchParams.get("providerId");
    const scope = searchParams.get("scope");

    const where: Record<string, unknown> = {};
    if (serviceId) where.serviceId = serviceId;
    if (providerId) where.service = { providerId };
    if (scope !== "all") where.status = "APPROVED";

    const reviews = await prisma.review.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        author: { select: { id: true, name: true, avatarUrl: true } },
        service: { select: { id: true, title: true, slug: true, providerId: true } },
      },
    });

    return NextResponse.json({ reviews });
  } catch (error) {
    const { createLogger } = await import("@/lib/logger");
    createLogger("api.reviews").error({ err: error }, "GET /api/reviews error");
    return NextResponse.json({ error: "Failed to fetch reviews" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuth();
    const body = await request.json();
    const parsed = reviewCreateSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid review" },
        { status: 400 }
      );
    }

    const { serviceId, bookingId, rating, title, comment } = parsed.data;

    const service = await prisma.service.findUnique({
      where: { id: serviceId },
      select: { id: true, providerId: true },
    });
    if (!service) {
      return NextResponse.json({ error: "Service not found" }, { status: 404 });
    }
    if (service.providerId === user.id) {
      return NextResponse.json(
        { error: "Providers cannot review their own service." },
        { status: 403 }
      );
    }

    let verifiedBookingId: string;
    if (bookingId) {
      const booking = await prisma.booking.findUnique({
        where: { id: bookingId },
        select: { id: true, customerId: true, serviceId: true, status: true, review: { select: { id: true } } },
      });
      if (!booking || booking.customerId !== user.id || booking.serviceId !== serviceId) {
        return NextResponse.json({ error: "Booking not found for this service." }, { status: 404 });
      }
      if (booking.status !== "COMPLETED") {
        return NextResponse.json(
          { error: "Reviews can only be submitted after booking completion." },
          { status: 403 }
        );
      }
      if (booking.review) {
        return NextResponse.json(
          { error: "A review has already been submitted for this booking." },
          { status: 409 }
        );
      }
      verifiedBookingId = booking.id;
    } else {
      const completedBooking = await prisma.booking.findFirst({
        where: {
          customerId: user.id,
          serviceId,
          status: "COMPLETED",
          review: null,
        },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      if (!completedBooking) {
        return NextResponse.json(
          { error: "You can only review services after completing a booking." },
          { status: 403 }
        );
      }
      verifiedBookingId = completedBooking.id;
    }

    const review = await prisma.review.create({
      data: {
        serviceId,
        bookingId: verifiedBookingId,
        authorId: user.id,
        rating,
        title: title?.trim() || null,
        comment: comment.trim(),
        status: "APPROVED",
      },
      include: {
        author: { select: { id: true, name: true, avatarUrl: true } },
      },
    });

    // Recompute service ratingAvg & ratingCount
    const agg = await prisma.review.aggregate({
      where: { serviceId, status: "APPROVED" },
      _avg: { rating: true },
      _count: { rating: true },
    });

    await prisma.service.update({
      where: { id: serviceId },
      data: {
        ratingAvg: Number((agg._avg.rating || 0).toFixed(2)),
        ratingCount: agg._count.rating,
      },
    });

    return NextResponse.json({ review }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    const { createLogger } = await import("@/lib/logger");
    createLogger("api.reviews").error({ err }, "POST /api/reviews error");
    return NextResponse.json({ error: "Failed to submit review" }, { status: 500 });
  }
}
