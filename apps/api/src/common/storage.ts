import { existsSync } from "node:fs";
import { mkdir, rename, unlink, writeFile } from "node:fs/promises";
import crypto from "node:crypto";
import path from "node:path";

export const ALLOWED_UPLOAD_FOLDERS = new Set([
  "services",
  "avatars",
  "verifications",
  "categories",
  "general",
]);

export const PRIVATE_UPLOAD_FOLDERS = new Set(["verifications"]);

export const SAFE_FILENAME_REGEX =
  /^[0-9]+-[a-f0-9-]+\.(jpg|png|webp|gif|pdf)$/;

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

  const headText = buffer
    .subarray(0, Math.min(512, buffer.length))
    .toString("utf8");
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
  if (
    buffer.length >= 5 &&
    buffer.subarray(0, 5).toString("ascii") === "%PDF-"
  ) {
    return { mimeType: "application/pdf", ext: ".pdf" };
  }

  return null;
}

export function getUploadRootDir(): string {
  const configured = process.env.UPLOAD_DIR?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  const cwdStorage = path.join(process.cwd(), "storage");
  if (existsSync(cwdStorage) || existsSync("/app/storage")) {
    return path.join(process.cwd(), "storage", "uploads");
  }
  const workspaceRootStorage = path.resolve(
    process.cwd(),
    "..",
    "..",
    "storage"
  );
  if (existsSync(workspaceRootStorage)) {
    return path.join(workspaceRootStorage, "uploads");
  }
  return path.join(process.cwd(), "storage", "uploads");
}

export async function writeFileAtomically(
  targetPath: string,
  data: Buffer | string,
  encoding?: BufferEncoding
): Promise<void> {
  const tmpPath = `${targetPath}.${crypto.randomUUID()}.tmp`;
  try {
    if (typeof data === "string") {
      await writeFile(tmpPath, data, encoding || "utf8");
    } else {
      await writeFile(tmpPath, data);
    }
    await rename(tmpPath, targetPath);
  } catch (err) {
    await unlink(tmpPath).catch(() => {});
    throw err;
  }
}

export async function saveUploadedBuffer(params: {
  buffer: Buffer;
  size: number;
  mimetype: string;
  folder?: string;
  ownerId?: string;
  writeMeta?: (metaPath: string, content: string) => Promise<void>;
}): Promise<StoredFile> {
  const maxMb = Number(process.env.UPLOAD_MAX_SIZE_MB || "5");
  const maxBytes = maxMb * 1024 * 1024;
  const trimmedFolder = (params.folder || "general").trim();

  if (
    !ALLOWED_UPLOAD_FOLDERS.has(trimmedFolder) ||
    trimmedFolder.includes("..") ||
    trimmedFolder.includes("/") ||
    trimmedFolder.includes("\\")
  ) {
    throw new Error("Invalid upload folder");
  }

  if (params.size <= 0 || params.buffer.length <= 0) {
    throw new Error("Uploaded file is empty");
  }
  if (params.size > maxBytes || params.buffer.length > maxBytes) {
    throw new Error(`File exceeds maximum size of ${maxMb}MB`);
  }

  const detected = detectFileSignature(params.buffer);
  if (!detected) {
    throw new Error(
      "Unsupported or invalid file signature. Allowed: JPEG, PNG, WEBP, GIF, PDF."
    );
  }

  const declaredType = (params.mimetype || "").toLowerCase().trim();
  const normalizedDeclared =
    declaredType === "image/jpg" ? "image/jpeg" : declaredType;
  if (
    normalizedDeclared &&
    normalizedDeclared !== "application/octet-stream" &&
    normalizedDeclared !== detected.mimeType
  ) {
    throw new Error(
      `File content (${detected.mimeType}) does not match declared type (${declaredType}).`
    );
  }

  const filename = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${detected.ext}`;
  const uploadDir = path.join(getUploadRootDir(), trimmedFolder);
  await mkdir(uploadDir, { recursive: true });
  const targetPath = path.join(uploadDir, filename);

  await writeFileAtomically(targetPath, params.buffer);

  if (PRIVATE_UPLOAD_FOLDERS.has(trimmedFolder) && params.ownerId) {
    const metaContent = JSON.stringify({
      ownerId: params.ownerId,
      createdAt: new Date().toISOString(),
    });
    const metaWriter =
      params.writeMeta ||
      ((p: string, c: string) => writeFileAtomically(p, c, "utf8"));
    try {
      await metaWriter(`${targetPath}.meta.json`, metaContent);
    } catch (metaErr) {
      await unlink(targetPath).catch(() => {});
      throw metaErr;
    }
  }

  return {
    url: `/api/uploads/${trimmedFolder}/${filename}`,
    filename,
    size: params.size,
    mimeType: detected.mimeType,
  };
}
