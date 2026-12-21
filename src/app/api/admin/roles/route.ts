import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireSuperAdmin, logAdminAction } from "@/lib/admin";
import { AuthError } from "@/lib/auth";

const DEFAULT_ROLE_PERMISSIONS: Record<string, string[]> = {
  CUSTOMER: ["browse_services", "create_bookings", "post_offers", "write_reviews", "manage_own_profile"],
  PROVIDER: ["manage_services", "manage_staff", "accept_bookings", "request_payouts", "reply_reviews"],
  STAFF: ["view_assigned_bookings", "update_job_status"],
  ADMIN: [
    "manage_users",
    "manage_services",
    "manage_categories",
    "manage_bookings",
    "manage_finance",
    "manage_cms",
    "manage_marketing",
    "manage_settings",
    "view_audit_logs",
  ],
  SUPER_ADMIN: [
    "manage_users",
    "manage_roles",
    "manage_services",
    "manage_categories",
    "manage_bookings",
    "manage_finance",
    "adjust_wallets",
    "manage_cms",
    "manage_marketing",
    "manage_settings",
    "manage_system",
    "view_audit_logs",
  ],
};

export async function GET() {
  try {
    await requireAdmin();
    const stored = await prisma.rolePermission.findMany();
    const map = new Map(stored.map((r) => [r.role, r.permissions]));
    const roles = ["CUSTOMER", "PROVIDER", "STAFF", "ADMIN", "SUPER_ADMIN"].map((role) => ({
      role,
      permissions: map.get(role) ?? DEFAULT_ROLE_PERMISSIONS[role],
    }));
    return NextResponse.json({ roles });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load roles" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const admin = await requireSuperAdmin();
    const { role, permissions } = await request.json();
    if (!["CUSTOMER", "PROVIDER", "STAFF", "ADMIN", "SUPER_ADMIN"].includes(role) || !Array.isArray(permissions)) {
      return NextResponse.json({ error: "Invalid role permissions payload" }, { status: 400 });
    }

    const updated = await prisma.rolePermission.upsert({
      where: { role },
      create: { role, permissions },
      update: { permissions },
    });

    await logAdminAction({
      adminId: admin.id,
      action: "UPDATE_ROLE_PERMISSIONS",
      entityType: "RolePermission",
      entityId: role,
      newValues: { permissions },
    });

    return NextResponse.json({ rolePermission: updated });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to update role permissions" }, { status: 500 });
  }
}
