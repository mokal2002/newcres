import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

export const ALLOWED_UPLOAD_FOLDERS = new Set([
  "services",
  "avatars",
  "verifications",
  "categories",
  "general",
]);

export const PRIVATE_UPLOAD_FOLDERS = new Set(["verifications"]);

export interface DetectedFileType {
  mimeType: string;
  ext: string;
}

export interface StoredFile {
  url: string;
  filename: string;
  size: number;
  mimeType: string;
}

const EXECUTABLE_OR_MARKUP_SNIFF = /(<html|<!doctype\s+html|<script|<svg|<\?php)/i;

export function detectFileSignature(buffer: Buffer): DetectedFileType | null {
  if (buffer.length < 4) return null;

  // Defense-in-depth: reject leading HTML/SVG/PHP signatures even in polyglots
  const headText = buffer.subarray(0, Math.min(512, buffer.length)).toString("utf8");
  if (EXECUTABLE_OR_MARKUP_SNIFF.test(headText)) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: "image/jpeg", ext: ".jpg" };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: "image/png", ext: ".png" };
  }

  // GIF: GIF87a / GIF89a
  if (buffer.length >= 6) {
    const gifHeader = buffer.subarray(0, 6).toString("ascii");
    if (gifHeader === "GIF87a" || gifHeader === "GIF89a") {
      return { mimeType: "image/gif", ext: ".gif" };
    }
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { mimeType: "image/webp", ext: ".webp" };
  }

  // PDF: %PDF-
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-") {
    return { mimeType: "application/pdf", ext: ".pdf" };
  }

  return null;
}

export function getUploadRootDir(): string {
  return path.join(process.cwd(), "storage", "uploads");
}

export async function saveUploadedFile(
  file: File,
  folder = "general",
  ownerId?: string
): Promise<StoredFile> {
  const maxMb = Number(process.env.UPLOAD_MAX_SIZE_MB || "5");
  const maxBytes = maxMb * 1024 * 1024;

  const trimmedFolder = folder.trim();
  if (
    !ALLOWED_UPLOAD_FOLDERS.has(trimmedFolder) ||
    trimmedFolder.includes("..") ||
    trimmedFolder.includes("/") ||
    trimmedFolder.includes("\\")
  ) {
    throw new Error("Invalid upload folder");
  }

  if (file.size <= 0) {
    throw new Error("Uploaded file is empty");
  }
  if (file.size > maxBytes) {
    throw new Error(`File exceeds maximum size of ${maxMb}MB`);
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const detected = detectFileSignature(buffer);
  if (!detected) {
    throw new Error("Unsupported or invalid file signature. Allowed: JPEG, PNG, WEBP, GIF, PDF.");
  }

  // Normalize image/jpg alias; reject mismatched declared MIME types (e.g. HTML claiming image/png)
  const declaredType = (file.type || "").toLowerCase().trim();
  const normalizedDeclared = declaredType === "image/jpg" ? "image/jpeg" : declaredType;
  if (
    normalizedDeclared &&
    normalizedDeclared !== "application/octet-stream" &&
    normalizedDeclared !== detected.mimeType
  ) {
    throw new Error(
      `File content (${detected.mimeType}) does not match declared type (${declaredType}).`
    );
  }

  // Never reuse client-supplied filename or extension
  const filename = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${detected.ext}`;
  const uploadDir = path.join(getUploadRootDir(), trimmedFolder);
  await mkdir(uploadDir, { recursive: true });
  const targetPath = path.join(uploadDir, filename);
  await writeFile(targetPath, buffer);

  if (PRIVATE_UPLOAD_FOLDERS.has(trimmedFolder) && ownerId) {
    await writeFile(
      `${targetPath}.meta.json`,
      JSON.stringify({ ownerId, createdAt: new Date().toISOString() }),
      "utf8"
    );
  }

  return {
    url: `/api/uploads/${trimmedFolder}/${filename}`,
    filename,
    size: file.size,
    mimeType: detected.mimeType,
  };
}
