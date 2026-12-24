import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin";
import { AuthError } from "@/lib/auth";
import { buildPaginationMeta, PaginationError, parsePaginationParams } from "@/lib/pagination";

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const { searchParams } = new URL(request.url);
    const entityType = searchParams.get("entityType") || "";
    const { page, pageSize, skip, take } = parsePaginationParams(searchParams, {
      defaultPageSize: 20,
      maxPageSize: 100,
    });

    const where = entityType ? { entityType } : {};
    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take,
        include: {
          admin: { select: { name: true, email: true } },
        },
      }),
      prisma.auditLog.count({ where }),
    ]);

    return NextResponse.json({
      logs,
      ...buildPaginationMeta(page, pageSize, total),
    });
  } catch (err) {
    if (err instanceof AuthError || err instanceof PaginationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load audit logs" }, { status: 500 });
  }
}
