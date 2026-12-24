import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { requireAuth, AuthError } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  ALLOWED_UPLOAD_FOLDERS,
  PRIVATE_UPLOAD_FOLDERS,
  detectFileSignature,
  getUploadRootDir,
} from "@/lib/storage";

const SAFE_FILENAME_REGEX = /^[0-9]+-[a-f0-9-]+\.(jpg|png|webp|gif|pdf)$/;

async function verifyPrivateDocumentAccess(
  user: { id: string; role: string; verificationDocUrl?: string | null },
  targetPath: string,
  publicUrl: string
): Promise<boolean> {
  if (user.role === "ADMIN" || user.role === "SUPER_ADMIN") {
    return true;
  }
  if (user.role !== "PROVIDER") {
    return false;
  }

  try {
    const metaRaw = await readFile(`${targetPath}.meta.json`, "utf8");
    const meta = JSON.parse(metaRaw) as { ownerId?: string };
    if (meta.ownerId === user.id) return true;
  } catch {
    // Fallback to DB ownership check if sidecar is absent
  }

  if (user.verificationDocUrl === publicUrl) {
    return true;
  }

  const req = await prisma.verificationRequest.findFirst({
    where: { documentUrl: publicUrl, userId: user.id },
    select: { id: true },
  });
  return Boolean(req);
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ path: string[] }> }
) {
  try {
    const segments = (await params).path;
    if (!Array.isArray(segments) || segments.length !== 2) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const [folder, filename] = segments;
    if (!ALLOWED_UPLOAD_FOLDERS.has(folder) || !SAFE_FILENAME_REGEX.test(filename)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const rootDir = path.resolve(getUploadRootDir());
    const targetPath = path.resolve(rootDir, folder, filename);
    if (!targetPath.startsWith(`${rootDir}${path.sep}`)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const isPrivate = PRIVATE_UPLOAD_FOLDERS.has(folder);
    if (isPrivate) {
      const user = await requireAuth();
      const publicUrl = `/api/uploads/${folder}/${filename}`;
      const allowed = await verifyPrivateDocumentAccess(user, targetPath, publicUrl);
      if (!allowed) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    }

    const buffer = await readFile(targetPath);
    const detected = detectFileSignature(buffer);
    if (!detected) {
      return NextResponse.json({ error: "Invalid stored file" }, { status: 400 });
    }

    const headers: Record<string, string> = {
      "Content-Type": detected.mimeType,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Cache-Control": isPrivate
        ? "private, no-store"
        : "public, max-age=31536000, immutable",
    };

    if (isPrivate || detected.mimeType === "application/pdf") {
      headers["Content-Disposition"] = `attachment; filename="${filename}"`;
    }

    return new NextResponse(buffer, { status: 200, headers });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}
