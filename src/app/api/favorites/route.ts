import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, AuthError } from "@/lib/auth";

export async function GET() {
  try {
    const user = await requireAuth();
    const favorites = await prisma.favorite.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      include: {
        service: {
          include: {
            category: { select: { name: true, slug: true } },
            provider: { select: { id: true, name: true, businessName: true, avatarUrl: true } },
          },
        },
        provider: {
          select: {
            id: true,
            name: true,
            businessName: true,
            avatarUrl: true,
            city: true,
            isVerifiedProvider: true,
          },
        },
      },
    });
    return NextResponse.json({ favorites });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load favorites" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuth();
    const { serviceId, providerId } = (await request.json()) as {
      serviceId?: string;
      providerId?: string;
    };

    if (!serviceId && !providerId) {
      return NextResponse.json({ error: "serviceId or providerId required" }, { status: 400 });
    }

    if (serviceId) {
      const existing = await prisma.favorite.findUnique({
        where: { userId_serviceId: { userId: user.id, serviceId } },
      });
      if (existing) {
        await prisma.favorite.delete({ where: { id: existing.id } });
        return NextResponse.json({ favorited: false });
      }
      await prisma.favorite.create({ data: { userId: user.id, serviceId } });
      return NextResponse.json({ favorited: true });
    }

    if (providerId) {
      const existing = await prisma.favorite.findUnique({
        where: { userId_providerId: { userId: user.id, providerId } },
      });
      if (existing) {
        await prisma.favorite.delete({ where: { id: existing.id } });
        return NextResponse.json({ favorited: false });
      }
      await prisma.favorite.create({ data: { userId: user.id, providerId } });
      return NextResponse.json({ favorited: true });
    }

    return NextResponse.json({ favorited: false });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to toggle favorite" }, { status: 500 });
  }
}
