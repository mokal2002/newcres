import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole, AuthError } from "@/lib/auth";

export async function PUT(request: Request) {
  try {
    await requireRole(["ADMIN", "SUPER_ADMIN"]);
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

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to save settings" }, { status: 500 });
  }
}
