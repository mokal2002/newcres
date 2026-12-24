import { NextResponse } from "next/server";
import { requireAuth, AuthError } from "@/lib/auth";
import { PRIVATE_UPLOAD_FOLDERS, saveUploadedFile } from "@/lib/storage";
import { checkRateLimit } from "@/lib/rate-limit";

export async function POST(request: Request) {
  try {
    const user = await requireAuth();
    const rl = checkRateLimit(`upload:${user.id}`, 30, 60_000);
    if (!rl.allowed) {
      return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
    }

    const formData = await request.formData();
    const file = formData.get("file");
    const folder = String(formData.get("folder") || "services").trim();

    if (
      PRIVATE_UPLOAD_FOLDERS.has(folder) &&
      user.role !== "PROVIDER" &&
      user.role !== "ADMIN" &&
      user.role !== "SUPER_ADMIN"
    ) {
      return NextResponse.json(
        { error: "Forbidden: insufficient permissions for verification upload" },
        { status: 403 }
      );
    }

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 });
    }

    const stored = await saveUploadedFile(file, folder, user.id);
    return NextResponse.json({ file: stored }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    const message = err instanceof Error ? err.message : "Upload failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
