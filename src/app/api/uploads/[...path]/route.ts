import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  ALLOWED_UPLOAD_FOLDERS,
  detectFileSignature,
  getUploadRootDir,
} from "@/lib/storage";

const SAFE_FILENAME_REGEX = /^[0-9]+-[a-f0-9-]+\.(jpg|png|webp|gif|pdf)$/;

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
      "Cache-Control": "public, max-age=31536000, immutable",
    };

    if (detected.mimeType === "application/pdf") {
      headers["Content-Disposition"] = `attachment; filename="${filename}"`;
    }

    return new NextResponse(buffer, { status: 200, headers });
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}
