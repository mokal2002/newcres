import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requireSuperAdmin, logAdminAction } from "@/lib/admin";
import { AuthError } from "@/lib/auth";

const ALLOWED_REVALIDATE_PATHS = [
  "/",
  "/services",
  "/categories",
  "/providers",
  "/offers",
] as const;

const ALLOWED_SET = new Set<string>(ALLOWED_REVALIDATE_PATHS);

export async function POST(request: Request) {
  try {
    const superAdmin = await requireSuperAdmin();

    let requestedPaths: string[] = [...ALLOWED_REVALIDATE_PATHS];
    try {
      const body = (await request.json()) as { paths?: unknown };
      if (body?.paths !== undefined) {
        if (
          !Array.isArray(body.paths) ||
          body.paths.length === 0 ||
          body.paths.some((p) => typeof p !== "string" || !ALLOWED_SET.has(p))
        ) {
          return NextResponse.json(
            { error: "Invalid revalidation path" },
            { status: 400 }
          );
        }
        requestedPaths = body.paths as string[];
      }
    } catch {
      // Empty body defaults to all allowed marketplace paths
    }

    for (const p of requestedPaths) {
      revalidatePath(p);
    }

    await logAdminAction({
      adminId: superAdmin.id,
      action: "REVALIDATE_CACHE",
      entityType: "Cache",
      newValues: { paths: requestedPaths },
    });

    return NextResponse.json({ ok: true, revalidated: requestedPaths });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: "Cache revalidation failed" },
      { status: 500 }
    );
  }
}
