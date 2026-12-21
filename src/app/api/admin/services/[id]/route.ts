import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, logAdminAction } from "@/lib/admin";
import { AuthError } from "@/lib/auth";

const updateSchema = z.object({
  title: z.string().min(3).max(160).optional(),
  description: z.string().min(10).max(5000).optional(),
  price: z.coerce.number().min(1).max(100000).optional(),
  priceType: z.enum(["FIXED", "HOURLY", "STARTING_FROM"]).optional(),
  durationMinutes: z.coerce.number().int().min(15).max(1440).optional(),
  categoryId: z.string().optional(),
  city: z.string().optional(),
  address: z.string().optional(),
  status: z.enum(["DRAFT", "PENDING", "PUBLISHED", "ARCHIVED"]).optional(),
  instantBooking: z.boolean().optional(),
  featured: z.boolean().optional(),
  includes: z.array(z.string()).optional(),
  gallery: z.array(z.string()).optional(),
  reason: z.string().optional(),
});

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin();
    const { id } = await params;
    const service = await prisma.service.findUnique({
      where: { id },
      include: {
        category: true,
        provider: { select: { id: true, name: true, email: true, businessName: true, isVerifiedProvider: true } },
        _count: { select: { bookings: true, reviews: true } },
      },
    });
    if (!service) {
      return NextResponse.json({ error: "Service not found" }, { status: 404 });
    }
    return NextResponse.json({ service });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load service" }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireAdmin();
    const { id } = await params;
    const existing = await prisma.service.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Service not found" }, { status: 404 });
    }

    const body = await request.json();
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid update payload" },
        { status: 400 }
      );
    }

    const { reason, ...updateData } = parsed.data;
    const updated = await prisma.service.update({
      where: { id },
      data: updateData,
    });

    await logAdminAction({
      adminId: admin.id,
      action: "UPDATE_SERVICE",
      entityType: "Service",
      entityId: id,
      previousValues: { status: existing.status, featured: existing.featured, price: Number(existing.price) },
      newValues: updateData,
      reason: reason ?? null,
    });

    return NextResponse.json({ service: updated });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to update service" }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireAdmin();
    const { id } = await params;
    const bookingCount = await prisma.booking.count({ where: { serviceId: id } });

    if (bookingCount > 0) {
      const archived = await prisma.service.update({
        where: { id },
        data: { status: "ARCHIVED" },
      });
      await logAdminAction({
        adminId: admin.id,
        action: "ARCHIVE_SERVICE",
        entityType: "Service",
        entityId: id,
        reason: `Archived instead of deleting because ${bookingCount} bookings reference it.`,
      });
      return NextResponse.json({ archived: true, service: archived });
    }

    await prisma.service.delete({ where: { id } });
    await logAdminAction({
      adminId: admin.id,
      action: "DELETE_SERVICE",
      entityType: "Service",
      entityId: id,
    });
    return NextResponse.json({ deleted: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to delete service" }, { status: 500 });
  }
}
