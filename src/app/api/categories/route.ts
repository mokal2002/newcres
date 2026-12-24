import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole, AuthError } from "@/lib/auth";
import { slugify } from "@/lib/format";

export async function GET() {
  try {
    const categories = await prisma.category.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: {
        _count: {
          select: { services: { where: { status: "PUBLISHED" } } },
        },
      },
    });
    return NextResponse.json({ categories });
  } catch (error) {
    const { createLogger } = await import("@/lib/logger");
    createLogger("api.categories").error({ err: error }, "GET /api/categories error");
    return NextResponse.json({ error: "Failed to fetch categories" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await requireRole(["ADMIN", "SUPER_ADMIN"]);
    const body = await request.json();
    const schema = z.object({
      name: z.string().min(2).max(80),
      description: z.string().max(400).optional(),
      icon: z.string().max(50).optional(),
      imageUrl: z.string().max(500).optional(),
    });
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid category data" }, { status: 400 });
    }

    const slug = slugify(parsed.data.name);
    const category = await prisma.category.create({
      data: {
        name: parsed.data.name,
        slug,
        description: parsed.data.description,
        icon: parsed.data.icon || "Sparkles",
        imageUrl: parsed.data.imageUrl,
      },
    });
    return NextResponse.json({ category }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to create category" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    await requireRole(["ADMIN", "SUPER_ADMIN"]);
    const body = await request.json();
    const schema = z.object({
      id: z.string().min(1),
      name: z.string().min(2).max(80).optional(),
      isActive: z.boolean().optional(),
    });
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid category update" }, { status: 400 });
    }

    const { id, ...updates } = parsed.data;
    const category = await prisma.category.update({
      where: { id },
      data: updates,
    });
    return NextResponse.json({ category });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to update category" }, { status: 500 });
  }
}
