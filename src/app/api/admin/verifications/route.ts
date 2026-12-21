import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, logAdminAction } from "@/lib/admin";
import { AuthError } from "@/lib/auth";

export async function GET() {
  try {
    await requireAdmin();
    const requests = await prisma.verificationRequest.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            businessName: true,
            isVerifiedProvider: true,
            verificationDocUrl: true,
          },
        },
      },
    });
    return NextResponse.json({ requests });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load verification requests" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const admin = await requireAdmin();
    const { id, status, reviewNotes } = await request.json();
    if (!id || !["APPROVED", "REJECTED"].includes(status)) {
      return NextResponse.json({ error: "Invalid verification decision" }, { status: 400 });
    }

    const existing = await prisma.verificationRequest.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Verification request not found" }, { status: 404 });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const req = await tx.verificationRequest.update({
        where: { id },
        data: {
          status,
          reviewNotes: reviewNotes ?? null,
          reviewedBy: admin.id,
          reviewedAt: new Date(),
        },
      });
      await tx.user.update({
        where: { id: existing.userId },
        data: { isVerifiedProvider: status === "APPROVED" },
      });
      return req;
    });

    await logAdminAction({
      adminId: admin.id,
      action: `VERIFICATION_${status}`,
      entityType: "VerificationRequest",
      entityId: id,
      newValues: { status, userId: existing.userId },
      reason: reviewNotes ?? null,
    });

    return NextResponse.json({ request: updated });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to update verification request" }, { status: 500 });
  }
}
