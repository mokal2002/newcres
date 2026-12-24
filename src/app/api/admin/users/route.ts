import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireSuperAdmin, isAdminRole, logAdminAction } from "@/lib/admin";
import { AuthError, revokeAllUserSessions } from "@/lib/auth";
import { attachRequestId, createLogger, getRequestId } from "@/lib/logger";
import { buildPaginationMeta, PaginationError, parsePaginationParams } from "@/lib/pagination";
import type { Prisma, UserRole } from "@prisma/client";

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q")?.trim() || "";
    const role = searchParams.get("role")?.trim() || "";
    const { page, pageSize, skip, take } = parsePaginationParams(searchParams, {
      defaultPageSize: 20,
      maxPageSize: 100,
    });

    const where: Prisma.UserWhereInput = {};
    if (role && ["CUSTOMER", "PROVIDER", "STAFF", "ADMIN", "SUPER_ADMIN"].includes(role)) {
      where.role = role as UserRole;
    }
    if (q) {
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        { businessName: { contains: q, mode: "insensitive" } },
      ];
    }

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          businessName: true,
          city: true,
          phone: true,
          isVerifiedProvider: true,
          isActive: true,
          walletBalance: true,
          createdAt: true,
          _count: {
            select: {
              services: true,
              customerBookings: true,
              providerBookings: true,
            },
          },
        },
      }),
      prisma.user.count({ where }),
    ]);

    return NextResponse.json({
      users,
      ...buildPaginationMeta(page, pageSize, total),
    });
  } catch (err) {
    if (err instanceof AuthError || err instanceof PaginationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load users" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const admin = await requireAdmin();
    const body = await request.json();
    const schema = z.object({
      userId: z.string().min(1),
      role: z.enum(["CUSTOMER", "PROVIDER", "STAFF", "ADMIN", "SUPER_ADMIN"]).optional(),
      isVerifiedProvider: z.boolean().optional(),
      isActive: z.boolean().optional(),
    });
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid user update" }, { status: 400 });
    }

    const { userId, ...updates } = parsed.data;
    if (userId === admin.id && (updates.isActive === false || (updates.role && updates.role !== admin.role))) {
      return NextResponse.json(
        { error: "Admins cannot suspend or demote their own account" },
        { status: 409 }
      );
    }

    const existing = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, isVerifiedProvider: true, isActive: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    if (
      updates.role !== undefined ||
      isAdminRole(existing.role)
    ) {
      await requireSuperAdmin();
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: updates,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isVerifiedProvider: true,
        isActive: true,
      },
    });

    const requestId = getRequestId(request);
    const log = createLogger("api.admin.users", { requestId });

    if (updates.isActive === false) {
      await revokeAllUserSessions(userId, "ACCOUNT_SUSPENDED");
      log.info({ event: "account_suspended", userId, adminId: admin.id }, "User account suspended");
    } else if (updates.role !== undefined && updates.role !== existing.role) {
      await revokeAllUserSessions(userId, "ROLE_CHANGED");
      log.info(
        { event: "user_role_changed", userId, adminId: admin.id, previousRole: existing.role, newRole: updates.role },
        "User role changed and sessions revoked"
      );
    }

    await logAdminAction({
      adminId: admin.id,
      action: "UPDATE_USER",
      entityType: "User",
      entityId: userId,
      previousValues: existing,
      newValues: updates,
    });

    return attachRequestId(NextResponse.json({ user: updated }), requestId);
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to update user" }, { status: 500 });
  }
}
