import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
]);

export interface StoredFile {
  url: string;
  filename: string;
  size: number;
  mimeType: string;
}

export async function saveUploadedFile(file: File, folder = "general"): Promise<StoredFile> {
  const maxMb = Number(process.env.UPLOAD_MAX_SIZE_MB || "5");
  const maxBytes = maxMb * 1024 * 1024;

  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error(`Unsupported file type: ${file.type}`);
  }
  if (file.size > maxBytes) {
    throw new Error(`File exceeds maximum size of ${maxMb}MB`);
  }

  const ext = path.extname(file.name).replace(/[^a-zA-Z0-9.]/g, "") || ".bin";
  const safeFolder = folder.replace(/[^a-zA-Z0-9_-]/g, "");
  const filename = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`;

  const uploadDir = path.join(process.cwd(), "public", "uploads", safeFolder);
  await mkdir(uploadDir, { recursive: true });

  const buffer = Buffer.from(await file.arrayBuffer());
  await writeFile(path.join(uploadDir, filename), buffer);

  return {
    url: `/uploads/${safeFolder}/${filename}`,
    filename,
    size: file.size,
    mimeType: file.type,
  };
}
