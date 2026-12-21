import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth, AuthError } from "@/lib/auth";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth();
    const { id } = await params;
    const body = await request.json();

    const schema = z.object({
      reply: z.string().min(2).max(2000).optional(),
      status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
    });
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const review = await prisma.review.findUnique({
      where: { id },
      include: { service: { select: { id: true, providerId: true } } },
    });

    if (!review) {
      return NextResponse.json({ error: "Review not found" }, { status: 404 });
    }

    const isOwner = review.service.providerId === user.id;
    const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
    if (!isOwner && !isAdmin) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const updated = await prisma.review.update({
      where: { id },
      data: {
        ...(parsed.data.reply ? { reply: parsed.data.reply, repliedAt: new Date() } : {}),
        ...(isAdmin && parsed.data.status ? { status: parsed.data.status } : {}),
      },
    });

    if (isAdmin && parsed.data.status) {
      const agg = await prisma.review.aggregate({
        where: { serviceId: review.serviceId, status: "APPROVED" },
        _avg: { rating: true },
        _count: { rating: true },
      });
      await prisma.service.update({
        where: { id: review.serviceId },
        data: {
          ratingAvg: Number((agg._avg.rating || 0).toFixed(2)),
          ratingCount: agg._count.rating,
        },
      });
    }

    return NextResponse.json({ review: updated });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to update review" }, { status: 500 });
  }
}
