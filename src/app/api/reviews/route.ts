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
    console.error("GET /api/reviews error:", error);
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

    const review = await prisma.review.create({
      data: {
        serviceId,
        bookingId: bookingId || null,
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
    console.error("POST /api/reviews error:", err);
    return NextResponse.json({ error: "Failed to submit review" }, { status: 500 });
  }
}
