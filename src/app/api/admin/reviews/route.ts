import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, logAdminAction } from "@/lib/admin";
import { AuthError } from "@/lib/auth";

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const { searchParams } = new URL(request.url);
    const kind = searchParams.get("kind") || "reviews";

    if (kind === "types") {
      const types = await prisma.reviewType.findMany({ orderBy: { sortOrder: "asc" } });
      return NextResponse.json({ types });
    }

    const rawPage = searchParams.get("page");
    const rawPageSize = searchParams.get("pageSize");
    const isPaginated = rawPage !== null || rawPageSize !== null;
    const page = isPaginated ? Math.max(1, Number(rawPage || "1")) : 1;
    const pageSize = isPaginated ? Math.min(100, Math.max(1, Number(rawPageSize || "20"))) : 100;

    const [reviews, total] = isPaginated
      ? await Promise.all([
          prisma.review.findMany({
            orderBy: { createdAt: "desc" },
            skip: (page - 1) * pageSize,
            take: pageSize,
            include: {
              service: { select: { title: true, slug: true } },
              author: { select: { name: true, email: true } },
            },
          }),
          prisma.review.count(),
        ])
      : [
          await prisma.review.findMany({
            orderBy: { createdAt: "desc" },
            take: 100,
            include: {
              service: { select: { title: true, slug: true } },
              author: { select: { name: true, email: true } },
            },
          }),
          0,
        ];

    if (isPaginated) {
      return NextResponse.json({
        reviews,
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        },
      });
    }

    return NextResponse.json({ reviews });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load reviews" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin();
    const { name, sortOrder } = await request.json();
    if (!name?.trim()) return NextResponse.json({ error: "Name is required" }, { status: 400 });
    const type = await prisma.reviewType.create({
      data: { name: name.trim(), sortOrder: Number(sortOrder || 0) },
    });
    await logAdminAction({ adminId: admin.id, action: "CREATE_REVIEW_TYPE", entityType: "ReviewType", entityId: type.id });
    return NextResponse.json({ type }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to create review type" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const admin = await requireAdmin();
    const body = await request.json();
    if (body.kind === "type") {
      const updated = await prisma.reviewType.update({
        where: { id: body.id },
        data: { isActive: body.isActive },
      });
      return NextResponse.json({ type: updated });
    }

    const { id, status } = body;
    if (!id || !["APPROVED", "PENDING", "REJECTED"].includes(status)) {
      return NextResponse.json({ error: "Invalid review moderation status" }, { status: 400 });
    }
    const updated = await prisma.review.update({
      where: { id },
      data: { status },
    });
    await logAdminAction({
      adminId: admin.id,
      action: `REVIEW_${status}`,
      entityType: "Review",
      entityId: id,
      newValues: { status },
    });
    return NextResponse.json({ review: updated });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to moderate review" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const admin = await requireAdmin();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    const kind = searchParams.get("kind");
    if (!id) return NextResponse.json({ error: "ID required" }, { status: 400 });

    if (kind === "type") {
      await prisma.reviewType.delete({ where: { id } });
      return NextResponse.json({ deleted: true });
    }

    await prisma.review.delete({ where: { id } });
    await logAdminAction({ adminId: admin.id, action: "DELETE_REVIEW", entityType: "Review", entityId: id });
    return NextResponse.json({ deleted: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Delete failed" }, { status: 500 });
  }
}
