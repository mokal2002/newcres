import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, logAdminAction } from "@/lib/admin";
import { AuthError, revokeAllUserSessions } from "@/lib/auth";

export async function GET() {
  try {
    await requireAdmin();
    const requests = await prisma.accountDeletionRequest.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        user: { select: { id: true, name: true, email: true, role: true, isActive: true } },
      },
    });
    return NextResponse.json({ requests });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load deletion requests" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const admin = await requireAdmin();
    const { id, status, reviewNotes } = await request.json();
    if (!id || !["APPROVED", "REJECTED", "COMPLETED"].includes(status)) {
      return NextResponse.json({ error: "Invalid deletion decision" }, { status: 400 });
    }

    const existing = await prisma.accountDeletionRequest.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Deletion request not found" }, { status: 404 });
    }

    if (existing.userId === admin.id) {
      return NextResponse.json({ error: "Admins cannot delete their own active account" }, { status: 409 });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const req = await tx.accountDeletionRequest.update({
        where: { id },
        data: {
          status,
          reviewNotes: reviewNotes ?? null,
          reviewedBy: admin.id,
          reviewedAt: new Date(),
        },
      });
      if (status === "COMPLETED" || status === "APPROVED") {
        // Safe deactivation preserving financial/booking history
        await tx.user.update({
          where: { id: existing.userId },
          data: { isActive: false },
        });
      }
      return req;
    });

    if (status === "COMPLETED" || status === "APPROVED") {
      await revokeAllUserSessions(existing.userId, "ACCOUNT_DEACTIVATED");
    }

    await logAdminAction({
      adminId: admin.id,
      action: `ACCOUNT_DELETION_${status}`,
      entityType: "AccountDeletionRequest",
      entityId: id,
      newValues: { status, userId: existing.userId },
      reason: reviewNotes ?? null,
    });

    return NextResponse.json({ request: updated });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to process deletion request" }, { status: 500 });
  }
}
