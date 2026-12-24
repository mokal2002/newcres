import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireSuperAdmin, logAdminAction } from "@/lib/admin";
import { AuthError, cleanupExpiredSessions } from "@/lib/auth";

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const kind = new URL(request.url).searchParams.get("kind") || "menus";

    if (kind === "menus") {
      return NextResponse.json({
        menus: await prisma.navigationMenu.findMany({ orderBy: [{ location: "asc" }, { sortOrder: "asc" }] }),
      });
    }

    if (kind === "plugins") {
      const settings = await prisma.platformSetting.findMany({
        where: { key: { in: ["plugin_stripe", "plugin_smtp", "plugin_sms"] } },
      });
      const map = Object.fromEntries(settings.map((s) => [s.key, s.value]));
      return NextResponse.json({
        integrations: [
          {
            key: "plugin_stripe",
            name: "Stripe Payments & Webhooks",
            configured: Boolean(process.env.STRIPE_SECRET_KEY),
            enabled: (map.plugin_stripe as { enabled?: boolean } | undefined)?.enabled ?? Boolean(process.env.STRIPE_SECRET_KEY),
            details: "Configured via STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET environment variables.",
          },
          {
            key: "plugin_smtp",
            name: "SMTP Transactional Email",
            configured: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER),
            enabled: (map.plugin_smtp as { enabled?: boolean } | undefined)?.enabled ?? Boolean(process.env.SMTP_HOST),
            details: "Configured via SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASS environment variables.",
          },
          {
            key: "plugin_sms",
            name: "SMS Notifications (Twilio)",
            configured: Boolean(process.env.TWILIO_ACCOUNT_SID),
            enabled: (map.plugin_sms as { enabled?: boolean } | undefined)?.enabled ?? false,
            details: "Requires TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN environment variables for live SMS.",
          },
        ],
      });
    }

    if (kind === "sessions") {
      const now = new Date();
      const [activeCount, revokedCount, expiredCount] = await Promise.all([
        prisma.session.count({ where: { revokedAt: null, expiresAt: { gt: now } } }),
        prisma.session.count({ where: { revokedAt: { not: null } } }),
        prisma.session.count({ where: { revokedAt: null, expiresAt: { lte: now } } }),
      ]);
      return NextResponse.json({ activeCount, revokedCount, expiredCount });
    }

    return NextResponse.json({ error: "Unknown system kind" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: "Failed to load system data" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin();
    const body = await request.json();

    if (body.kind === "menu") {
      const href = String(body.href || "").trim();
      if (!href.startsWith("/") && !href.startsWith("https://")) {
        return NextResponse.json({ error: "Menu link must start with / or https://" }, { status: 400 });
      }
      const menu = await prisma.navigationMenu.create({
        data: {
          label: body.label,
          href,
          location: body.location || "HEADER",
          sortOrder: Number(body.sortOrder || 0),
          roleScope: body.roleScope || "ALL",
        },
      });
      await logAdminAction({ adminId: admin.id, action: "CREATE_MENU_ITEM", entityType: "NavigationMenu", entityId: menu.id });
      return NextResponse.json({ menu }, { status: 201 });
    }

    if (body.kind === "revalidate") {
      const superAdmin = await requireSuperAdmin();
      const paths = ["/", "/services", "/categories", "/providers", "/offers"];
      for (const p of paths) revalidatePath(p);
      await logAdminAction({
        adminId: superAdmin.id,
        action: "REVALIDATE_CACHE",
        entityType: "Cache",
        newValues: { paths },
      });
      return NextResponse.json({ ok: true, revalidated: paths });
    }

    if (body.kind === "cleanup-sessions") {
      const superAdmin = await requireSuperAdmin();
      const limit = Number(body.limit || 500);
      const result = await cleanupExpiredSessions(limit);
      await logAdminAction({
        adminId: superAdmin.id,
        action: "CLEANUP_EXPIRED_SESSIONS",
        entityType: "Session",
        newValues: { deleted: result.deleted },
      });
      return NextResponse.json({ ok: true, ...result });
    }

    return NextResponse.json({ error: "Invalid system action" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: "System action failed" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    await requireAdmin();
    const body = await request.json();
    if (body.kind === "menu") {
      const menu = await prisma.navigationMenu.update({
        where: { id: body.id },
        data: { isVisible: body.isVisible },
      });
      return NextResponse.json({ menu });
    }
    if (body.kind === "plugin") {
      const superAdmin = await requireSuperAdmin();
      await prisma.platformSetting.upsert({
        where: { key: body.key },
        create: { key: body.key, value: { enabled: Boolean(body.enabled) } },
        update: { value: { enabled: Boolean(body.enabled) } },
      });
      await logAdminAction({
        adminId: superAdmin.id,
        action: "TOGGLE_INTEGRATION",
        entityType: "PlatformSetting",
        entityId: body.key,
        newValues: { enabled: Boolean(body.enabled) },
      });
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Invalid kind" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: "Update failed" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    await requireAdmin();
    const id = new URL(request.url).searchParams.get("id");
    if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
    await prisma.navigationMenu.delete({ where: { id } });
    return NextResponse.json({ deleted: true });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: "Delete failed" }, { status: 500 });
  }
}
