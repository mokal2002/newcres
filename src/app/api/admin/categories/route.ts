import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, logAdminAction } from "@/lib/admin";
import { AuthError } from "@/lib/auth";

const categorySchema = z.object({
  name: z.string().min(2).max(100),
  description: z.string().max(1000).optional().nullable(),
  icon: z.string().max(100).optional().nullable(),
  imageUrl: z.string().max(500).optional().nullable(),
  sortOrder: z.coerce.number().int().default(0),
  isActive: z.boolean().default(true),
  featured: z.boolean().default(false),
  seoTitle: z.string().max(160).optional().nullable(),
  seoDescription: z.string().max(320).optional().nullable(),
  parentId: z.string().optional().nullable(),
});

export async function GET() {
  try {
    await requireAdmin();
    const categories = await prisma.category.findMany({
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: {
        parent: { select: { id: true, name: true } },
        _count: { select: { services: true, children: true } },
      },
    });
    return NextResponse.json({ categories });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load categories" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin();
    const body = await request.json();
    const parsed = categorySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid category data" },
        { status: 400 }
      );
    }

    const slug = parsed.data.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

    const existing = await prisma.category.findUnique({ where: { slug } });
    const finalSlug = existing ? `${slug}-${Date.now().toString(36)}` : slug;

    const category = await prisma.category.create({
      data: {
        ...parsed.data,
        parentId: parsed.data.parentId || null,
        slug: finalSlug,
      },
    });

    await logAdminAction({
      adminId: admin.id,
      action: "CREATE_CATEGORY",
      entityType: "Category",
      entityId: category.id,
      newValues: { name: category.name, parentId: category.parentId },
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
    const admin = await requireAdmin();
    const body = await request.json();
    const { id, ...rest } = body;
    if (!id) {
      return NextResponse.json({ error: "Category id is required" }, { status: 400 });
    }

    const parsed = categorySchema.partial().safeParse(rest);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid update payload" },
        { status: 400 }
      );
    }

    const updated = await prisma.category.update({
      where: { id },
      data: {
        ...parsed.data,
        parentId: parsed.data.parentId === "" ? null : parsed.data.parentId,
      },
    });

    await logAdminAction({
      adminId: admin.id,
      action: "UPDATE_CATEGORY",
      entityType: "Category",
      entityId: id,
      newValues: parsed.data,
    });

    return NextResponse.json({ category: updated });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to update category" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const admin = await requireAdmin();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Category id is required" }, { status: 400 });
    }

    const [svcCount, childCount] = await Promise.all([
      prisma.service.count({ where: { categoryId: id } }),
      prisma.category.count({ where: { parentId: id } }),
    ]);

    if (svcCount > 0 || childCount > 0) {
      return NextResponse.json(
        {
          error: `Cannot delete: ${svcCount} services and ${childCount} subcategories still reference this category. Deactivate it instead.`,
        },
        { status: 409 }
      );
    }

    await prisma.category.delete({ where: { id } });
    await logAdminAction({
      adminId: admin.id,
      action: "DELETE_CATEGORY",
      entityType: "Category",
      entityId: id,
    });

    return NextResponse.json({ deleted: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to delete category" }, { status: 500 });
  }
}
