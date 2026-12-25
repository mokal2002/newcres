import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, getSessionUser, AuthError } from "@/lib/auth";
import { serviceUpdateSchema } from "@/lib/validations";
import { EntitlementError, assertProviderServiceEntitlement } from "@/lib/entitlements";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const service = await prisma.service.findFirst({
      where: { OR: [{ id }, { slug: id }] },
      include: {
        category: true,
        location: true,
        provider: {
          select: {
            id: true,
            name: true,
            businessName: true,
            avatarUrl: true,
            bio: true,
            city: true,
            country: true,
            isVerifiedProvider: true,
            servicePinCodes: true,
            createdAt: true,
            staffMembers: {
              where: { isActive: true },
              select: { id: true, name: true, role: true, avatarUrl: true },
            },
          },
        },
        reviews: {
          where: { status: "APPROVED" },
          orderBy: { createdAt: "desc" },
          include: {
            author: { select: { id: true, name: true, avatarUrl: true } },
          },
        },
      },
    });

    if (!service) {
      return NextResponse.json({ error: "Service not found" }, { status: 404 });
    }

    if (service.status !== "PUBLISHED") {
      const viewer = await getSessionUser();
      const canView =
        viewer &&
        (viewer.id === service.providerId ||
          viewer.role === "ADMIN" ||
          viewer.role === "SUPER_ADMIN");
      if (!canView) {
        return NextResponse.json({ error: "Service not found" }, { status: 404 });
      }
    }

    return NextResponse.json({ service });
  } catch (error) {
    const { createLogger } = await import("@/lib/logger");
    createLogger("api.services.detail").error({ err: error }, "GET /api/services/[id] error");
    return NextResponse.json({ error: "Failed to load service" }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth();
    const { id } = await params;

    const existing = await prisma.service.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Service not found" }, { status: 404 });
    }

    if (existing.providerId !== user.id && user.role !== "ADMIN" && user.role !== "SUPER_ADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    const parsed = serviceUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid update payload" },
        { status: 400 }
      );
    }

    const adminFields =
      user.role === "ADMIN" || user.role === "SUPER_ADMIN"
        ? {
            ...(body.status ? { status: body.status } : {}),
            ...(typeof body.featured === "boolean" ? { featured: body.featured } : {}),
          }
        : body.status && ["DRAFT", "PUBLISHED", "ARCHIVED"].includes(body.status)
          ? { status: body.status }
          : {};

    const nextStatus =
      (adminFields as { status?: string }).status ?? existing.status;

    const updated = await prisma.$transaction(async (tx) => {
      if (user.role === "PROVIDER") {
        const isRestoring = existing.status === "ARCHIVED" && nextStatus !== "ARCHIVED";
        const isPublishing = nextStatus === "PUBLISHED" && existing.status !== "PUBLISHED";
        if (isRestoring || isPublishing) {
          await assertProviderServiceEntitlement(tx, user.id, {
            isPublishing: nextStatus === "PUBLISHED",
            alreadyCounted: !isRestoring,
          });
        }
      }

      return tx.service.update({
        where: { id },
        data: {
          ...parsed.data,
          ...adminFields,
        },
      });
    });

    return NextResponse.json({ service: updated });
  } catch (err) {
    if (err instanceof AuthError || err instanceof EntitlementError) {
      return NextResponse.json(
        { error: err.message, ...(err instanceof EntitlementError ? { code: err.code } : {}) },
        { status: err.status }
      );
    }
    const { createLogger } = await import("@/lib/logger");
    createLogger("api.services.detail").error({ err }, "PATCH /api/services/[id] error");
    return NextResponse.json({ error: "Failed to update service" }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth();
    const { id } = await params;

    const existing = await prisma.service.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Service not found" }, { status: 404 });
    }
    if (existing.providerId !== user.id && user.role !== "ADMIN" && user.role !== "SUPER_ADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const bookingCount = await prisma.booking.count({ where: { serviceId: id } });
    if (bookingCount > 0) {
      const archived = await prisma.service.update({
        where: { id },
        data: { status: "ARCHIVED" },
      });
      return NextResponse.json({
        ok: true,
        archived: true,
        service: archived,
        message: "Service has historical bookings and was archived to preserve records.",
      });
    }

    await prisma.service.delete({ where: { id } });
    return NextResponse.json({ ok: true, archived: false });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to delete service" }, { status: 500 });
  }
}
