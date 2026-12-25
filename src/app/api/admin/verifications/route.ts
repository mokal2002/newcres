import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, logAdminAction } from "@/lib/admin";
import { AuthError } from "@/lib/auth";
import { buildPaginationMeta, PaginationError, parsePaginationParams } from "@/lib/pagination";

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const { searchParams } = new URL(request.url);
    const { page, pageSize, skip, take } = parsePaginationParams(searchParams, {
      defaultPageSize: 20,
      maxPageSize: 100,
    });
    const [requests, total] = await Promise.all([
      prisma.verificationRequest.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take,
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
      }),
      prisma.verificationRequest.count(),
    ]);
    return NextResponse.json({ requests, ...buildPaginationMeta(page, pageSize, total) });
  } catch (err) {
    if (err instanceof AuthError || err instanceof PaginationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load verification requests" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const admin = await requireAdmin();
    const { id, status, reviewNotes } = await request.json();
    if (!id || !["APPROVED", "REJECTED", "RESUBMISSION_REQUIRED"].includes(status)) {
      return NextResponse.json({ error: "Invalid verification decision" }, { status: 400 });
    }
    if ((status === "REJECTED" || status === "RESUBMISSION_REQUIRED") && !String(reviewNotes || "").trim()) {
      return NextResponse.json(
        { error: "Please provide review notes / reason for rejection or resubmission." },
        { status: 400 }
      );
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
