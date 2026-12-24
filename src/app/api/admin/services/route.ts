import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, logAdminAction } from "@/lib/admin";
import { AuthError } from "@/lib/auth";
import { buildPaginationMeta, PaginationError, parsePaginationParams } from "@/lib/pagination";
import type { Prisma, ServiceStatus } from "@prisma/client";

const createServiceSchema = z.object({
  title: z.string().min(3).max(160),
  description: z.string().min(10).max(5000),
  price: z.coerce.number().min(1).max(100000),
  priceType: z.enum(["FIXED", "HOURLY", "STARTING_FROM"]).default("FIXED"),
  durationMinutes: z.coerce.number().int().min(15).max(1440).default(60),
  categoryId: z.string().min(1),
  providerId: z.string().min(1),
  city: z.string().optional(),
  address: z.string().optional(),
  status: z.enum(["DRAFT", "PENDING", "PUBLISHED", "ARCHIVED"]).default("PUBLISHED"),
  instantBooking: z.boolean().default(true),
  featured: z.boolean().default(false),
  gallery: z.array(z.string()).default([]),
  includes: z.array(z.string()).default([]),
});

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q")?.trim() || "";
    const status = searchParams.get("status")?.trim() || "";
    const categoryId = searchParams.get("categoryId")?.trim() || "";
    const featured = searchParams.get("featured");
    const { page, pageSize, skip, take } = parsePaginationParams(searchParams, {
      defaultPageSize: 20,
      maxPageSize: 100,
    });

    const where: Prisma.ServiceWhereInput = {};
    if (q) {
      where.OR = [
        { title: { contains: q, mode: "insensitive" } },
        { city: { contains: q, mode: "insensitive" } },
      ];
    }
    if (status) where.status = status as ServiceStatus;
    if (categoryId) where.categoryId = categoryId;
    if (featured === "true") where.featured = true;

    const [services, total, providers, categories] = await Promise.all([
      prisma.service.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take,
        include: {
          category: { select: { id: true, name: true, slug: true } },
          provider: { select: { id: true, name: true, businessName: true, email: true } },
          _count: { select: { bookings: true, reviews: true } },
        },
      }),
      prisma.service.count({ where }),
      prisma.user.findMany({
        where: { role: "PROVIDER", isActive: true },
        select: { id: true, name: true, businessName: true },
        orderBy: { name: "asc" },
        take: 200,
      }),
      prisma.category.findMany({
        where: { isActive: true },
        select: { id: true, name: true, parentId: true },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        take: 200,
      }),
    ]);

    return NextResponse.json({
      services,
      ...buildPaginationMeta(page, pageSize, total),
      providers,
      categories,
    });
  } catch (err) {
    if (err instanceof AuthError || err instanceof PaginationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to fetch services" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin();
    const body = await request.json();
    const parsed = createServiceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid service payload" },
        { status: 400 }
      );
    }

    const baseSlug = parsed.data.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const slug = `${baseSlug}-${Date.now().toString(36)}`;

    const service = await prisma.service.create({
      data: {
        ...parsed.data,
        slug,
      },
    });

    await logAdminAction({
      adminId: admin.id,
      action: "CREATE_SERVICE",
      entityType: "Service",
      entityId: service.id,
      newValues: { title: service.title, status: service.status, price: Number(service.price) },
    });

    return NextResponse.json({ service }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to create service" }, { status: 500 });
  }
}
