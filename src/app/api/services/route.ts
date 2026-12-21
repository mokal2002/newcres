import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole, AuthError } from "@/lib/auth";
import { serviceCreateSchema } from "@/lib/validations";
import { slugify } from "@/lib/format";
import type { Prisma } from "@prisma/client";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q")?.trim() || "";
    const category = searchParams.get("category")?.trim() || "";
    const location = searchParams.get("location")?.trim() || "";
    const minPrice = searchParams.get("minPrice");
    const maxPrice = searchParams.get("maxPrice");
    const minRating = searchParams.get("minRating");
    const sort = searchParams.get("sort") || "newest";
    const featured = searchParams.get("featured");
    const providerId = searchParams.get("providerId");
    const page = Math.max(1, Number(searchParams.get("page") || "1"));
    const limit = Math.min(50, Math.max(1, Number(searchParams.get("limit") || "12")));

    const where: Prisma.ServiceWhereInput = {
      status: "PUBLISHED",
    };

    if (q) {
      where.OR = [
        { title: { contains: q, mode: "insensitive" } },
        { description: { contains: q, mode: "insensitive" } },
        { city: { contains: q, mode: "insensitive" } },
      ];
    }

    if (category) {
      where.category = { slug: category };
    }

    if (location) {
      where.OR = [
        ...(where.OR || []),
        { city: { contains: location, mode: "insensitive" } },
        { address: { contains: location, mode: "insensitive" } },
        { country: { contains: location, mode: "insensitive" } },
      ];
    }

    if (minPrice || maxPrice) {
      where.price = {};
      if (minPrice) where.price.gte = Number(minPrice);
      if (maxPrice) where.price.lte = Number(maxPrice);
    }

    if (minRating) {
      where.ratingAvg = { gte: Number(minRating) };
    }

    if (featured === "true") {
      where.featured = true;
    }

    if (providerId) {
      where.providerId = providerId;
    }

    let orderBy: Prisma.ServiceOrderByWithRelationInput = { createdAt: "desc" };
    if (sort === "price_asc") orderBy = { price: "asc" };
    else if (sort === "price_desc") orderBy = { price: "desc" };
    else if (sort === "rating") orderBy = { ratingAvg: "desc" };

    const [services, total] = await Promise.all([
      prisma.service.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
        include: {
          category: { select: { id: true, name: true, slug: true } },
          provider: {
            select: {
              id: true,
              name: true,
              businessName: true,
              avatarUrl: true,
              isVerifiedProvider: true,
              city: true,
            },
          },
        },
      }),
      prisma.service.count({ where }),
    ]);

    return NextResponse.json({
      services,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error("GET /api/services error:", error);
    return NextResponse.json({ error: "Failed to load services" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole(["PROVIDER", "ADMIN", "SUPER_ADMIN"]);
    const body = await request.json();
    const parsed = serviceCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid service data" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const baseSlug = slugify(data.title) || "service";
    const existingSlug = await prisma.service.findUnique({ where: { slug: baseSlug } });
    const slug = existingSlug ? `${baseSlug}-${Date.now().toString(36)}` : baseSlug;

    const service = await prisma.service.create({
      data: {
        title: data.title,
        slug,
        description: data.description,
        shortDescription: data.shortDescription || data.description.slice(0, 160),
        price: data.price,
        priceType: data.priceType,
        durationMinutes: data.durationMinutes,
        categoryId: data.categoryId,
        providerId: user.id,
        address: data.address || user.address,
        city: data.city || user.city,
        country: data.country || user.country,
        phone: data.phone || user.phone,
        email: data.email || user.email,
        instantBooking: data.instantBooking,
        gallery: data.gallery,
        includes: data.includes,
        status: "PUBLISHED",
      },
      include: {
        category: true,
      },
    });

    return NextResponse.json({ service }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/services error:", err);
    return NextResponse.json({ error: "Failed to create service" }, { status: 500 });
  }
}
