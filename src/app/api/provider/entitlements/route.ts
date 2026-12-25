import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole, AuthError } from "@/lib/auth";
import { EntitlementError, getProviderEntitlementSummary } from "@/lib/entitlements";

export async function GET() {
  try {
    const user = await requireRole(["PROVIDER", "ADMIN", "SUPER_ADMIN"]);
    const summary = await getProviderEntitlementSummary(prisma, user.id);
    return NextResponse.json({ entitlements: summary });
  } catch (err) {
    if (err instanceof AuthError || err instanceof EntitlementError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load entitlements" }, { status: 500 });
  }
}
