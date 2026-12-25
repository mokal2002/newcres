import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole, getSessionUser, AuthError } from "@/lib/auth";
import { serviceCreateSchema } from "@/lib/validations";
import { slugify } from "@/lib/format";
import { isValidIndianPinCode } from "@/lib/pincode";
import { EntitlementError, assertProviderServiceEntitlement } from "@/lib/entitlements";
import type { Prisma } from "@prisma/client";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q")?.trim() || "";
    const category = searchParams.get("category")?.trim() || "";
    const location = searchParams.get("location")?.trim() || "";
    const pinCode = searchParams.get("pinCode")?.trim() || "";
    const scope = searchParams.get("scope") || "";
    const minPrice = searchParams.get("minPrice");
    const maxPrice = searchParams.get("maxPrice");
    const minRating = searchParams.get("minRating");
    const sort = searchParams.get("sort") || "newest";
    const featured = searchParams.get("featured");
    const providerId = searchParams.get("providerId");
    const page = Math.max(1, Number(searchParams.get("page") || "1"));
    const limit = Math.min(50, Math.max(1, Number(searchParams.get("limit") || "12")));

    if (pinCode && !isValidIndianPinCode(pinCode)) {
      return NextResponse.json(
        { error: "Invalid Indian PIN code. Enter a 6-digit PIN starting with 1-9." },
        { status: 400 }
      );
    }

    const andConditions: Prisma.ServiceWhereInput[] = [];
    const where: Prisma.ServiceWhereInput = {};

    if (scope === "mine" || scope === "provider") {
      const sessionUser = await getSessionUser();
      if (!sessionUser) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      if (sessionUser.role === "ADMIN" || sessionUser.role === "SUPER_ADMIN") {
        // Admin sees all statuses
      } else {
        where.providerId = sessionUser.id;
      }
    } else {
      where.status = "PUBLISHED";
      where.provider = { isActive: true, isVerifiedProvider: true };
      if (providerId) {
        where.providerId = providerId;
      }
    }

    if (q) {
      andConditions.push({
        OR: [
          { title: { contains: q, mode: "insensitive" } },
          { description: { contains: q, mode: "insensitive" } },
          { city: { contains: q, mode: "insensitive" } },
        ],
      });
    }

    if (category) {
      where.category = { OR: [{ slug: category }, { parent: { slug: category } }] };
    }

    if (location) {
      andConditions.push({
        OR: [
          { city: { contains: location, mode: "insensitive" } },
          { address: { contains: location, mode: "insensitive" } },
          { country: { contains: location, mode: "insensitive" } },
          ...(isValidIndianPinCode(location)
            ? [
                { servicePinCodes: { has: location } },
                { inheritProviderPinCodes: true, provider: { servicePinCodes: { has: location } } },
              ]
            : []),
        ],
      });
    }

    if (pinCode) {
      andConditions.push({
        OR: [
          { servicePinCodes: { has: pinCode } },
          { inheritProviderPinCodes: true, provider: { servicePinCodes: { has: pinCode } } },
          {
            AND: [
              { servicePinCodes: { isEmpty: true } },
              {
                OR: [
                  { inheritProviderPinCodes: false },
                  { provider: { servicePinCodes: { isEmpty: true } } },
                ],
              },
            ],
          },
        ],
      });
    }

    if (andConditions.length > 0) {
      where.AND = andConditions;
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
              servicePinCodes: true,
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
    const { createLogger } = await import("@/lib/logger");
    createLogger("api.services").error({ err: error }, "GET /api/services error");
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
    const requestedDraft = data.status === "DRAFT" || body.isPublished === false;
    const targetStatus = requestedDraft ? "DRAFT" : "PUBLISHED";

    const service = await prisma.$transaction(async (tx) => {
      if (user.role === "PROVIDER") {
        await assertProviderServiceEntitlement(tx, user.id, {
          isPublishing: targetStatus === "PUBLISHED",
          alreadyCounted: false,
        });
      }

      const baseSlug = slugify(data.title) || "service";
      const existingSlug = await tx.service.findUnique({ where: { slug: baseSlug } });
      const slug = existingSlug ? `${baseSlug}-${Date.now().toString(36)}` : baseSlug;

      return tx.service.create({
        data: {
          title: data.title,
          slug,
          description: data.description,
          shortDescription: data.shortDescription || data.description.slice(0, 160),
          price: data.price,
          currency: (process.env.DEFAULT_CURRENCY || "INR").toUpperCase(),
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
          servicePinCodes: data.servicePinCodes,
          inheritProviderPinCodes: data.inheritProviderPinCodes,
          status: targetStatus,
        },
        include: {
          category: true,
        },
      });
    });

    return NextResponse.json({ service }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError || err instanceof EntitlementError) {
      return NextResponse.json(
        { error: err.message, ...(err instanceof EntitlementError ? { code: err.code } : {}) },
        { status: err.status }
      );
    }
    const { createLogger } = await import("@/lib/logger");
    createLogger("api.services").error({ err }, "POST /api/services error");
    return NextResponse.json({ error: "Failed to create service" }, { status: 500 });
  }
}
