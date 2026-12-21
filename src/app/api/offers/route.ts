import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, requireRole, AuthError } from "@/lib/auth";
import { offerCreateSchema, quoteCreateSchema } from "@/lib/validations";

export async function GET() {
  try {
    const offers = await prisma.serviceOffer.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        customer: { select: { id: true, name: true, avatarUrl: true, city: true } },
        category: { select: { id: true, name: true, slug: true } },
        quotes: {
          include: {
            provider: {
              select: { id: true, name: true, businessName: true, isVerifiedProvider: true },
            },
          },
        },
      },
    });
    return NextResponse.json({ offers });
  } catch {
    return NextResponse.json({ error: "Failed to load offers" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuth();
    const body = await request.json();

    // If quote payload
    if (body.offerId) {
      await requireRole(["PROVIDER", "ADMIN", "SUPER_ADMIN"]);
      const parsed = quoteCreateSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ error: "Invalid quote" }, { status: 400 });
      }
      const quote = await prisma.offerQuote.create({
        data: {
          offerId: parsed.data.offerId,
          providerId: user.id,
          quotedPrice: parsed.data.quotedPrice,
          message: parsed.data.message,
        },
      });
      return NextResponse.json({ quote }, { status: 201 });
    }

    const parsed = offerCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid offer request" }, { status: 400 });
    }

    const offer = await prisma.serviceOffer.create({
      data: {
        customerId: user.id,
        title: parsed.data.title,
        description: parsed.data.description,
        budget: parsed.data.budget ?? null,
        location: parsed.data.location ?? null,
        categoryId: parsed.data.categoryId ?? null,
      },
    });
    return NextResponse.json({ offer }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Operation failed" }, { status: 500 });
  }
}
