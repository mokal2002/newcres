import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, logAdminAction } from "@/lib/admin";
import { AuthError } from "@/lib/auth";

export async function GET() {
  try {
    await requireAdmin();
    const settings = await prisma.platformSetting.findMany({
      orderBy: { key: "asc" },
    });
    return NextResponse.json({
      settings: Object.fromEntries(settings.map((s) => [s.key, s.value])),
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load settings" }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const admin = await requireAdmin();
    const body = (await request.json()) as Record<string, unknown>;

    const entries = Object.entries(body);
    await Promise.all(
      entries.map(([key, value]) =>
        prisma.platformSetting.upsert({
          where: { key },
          create: { key, value: value as object },
          update: { value: value as object },
        })
      )
    );

    await logAdminAction({
      adminId: admin.id,
      action: "UPDATE_PLATFORM_SETTINGS",
      entityType: "PlatformSetting",
      entityId: entries.map(([k]) => k).join(","),
      newValues: body,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to save settings" }, { status: 500 });
  }
}
