import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, logAdminAction } from "@/lib/admin";
import { AuthError } from "@/lib/auth";

export async function GET() {
  try {
    await requireAdmin();
    const offers = await prisma.serviceOffer.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        customer: { select: { name: true, email: true } },
        category: { select: { name: true } },
        _count: { select: { quotes: true } },
      },
    });
    return NextResponse.json({ offers });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to fetch offers" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const admin = await requireAdmin();
    const { id, status } = await request.json();
    if (!id || !["OPEN", "BOOKED", "CLOSED"].includes(status)) {
      return NextResponse.json({ error: "Invalid offer update" }, { status: 400 });
    }
    const updated = await prisma.serviceOffer.update({
      where: { id },
      data: { status },
    });
    await logAdminAction({
      adminId: admin.id,
      action: "UPDATE_OFFER_STATUS",
      entityType: "ServiceOffer",
      entityId: id,
      newValues: { status },
    });
    return NextResponse.json({ offer: updated });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to update offer" }, { status: 500 });
  }
}
