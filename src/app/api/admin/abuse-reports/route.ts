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
    const [reports, total] = await Promise.all([
      prisma.abuseReport.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take,
        include: {
          reporter: { select: { name: true, email: true } },
        },
      }),
      prisma.abuseReport.count(),
    ]);
    return NextResponse.json({ reports, ...buildPaginationMeta(page, pageSize, total) });
  } catch (err) {
    if (err instanceof AuthError || err instanceof PaginationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load abuse reports" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const admin = await requireAdmin();
    const { id, status, adminNotes } = await request.json();
    if (!id || !["OPEN", "UNDER_REVIEW", "RESOLVED", "DISMISSED"].includes(status)) {
      return NextResponse.json({ error: "Invalid abuse report status" }, { status: 400 });
    }

    const updated = await prisma.abuseReport.update({
      where: { id },
      data: {
        status,
        adminNotes: adminNotes ?? undefined,
        resolvedBy: ["RESOLVED", "DISMISSED"].includes(status) ? admin.id : null,
        resolvedAt: ["RESOLVED", "DISMISSED"].includes(status) ? new Date() : null,
      },
    });

    await logAdminAction({
      adminId: admin.id,
      action: `ABUSE_REPORT_${status}`,
      entityType: "AbuseReport",
      entityId: id,
      newValues: { status, adminNotes },
    });

    return NextResponse.json({ report: updated });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to update abuse report" }, { status: 500 });
  }
}
