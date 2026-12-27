import { open, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { Inject, Injectable } from "@nestjs/common";
import type { PrismaClient } from "@prisma/client";
import { AuthService, PRISMA_CLIENT } from "../auth/auth.service";
import { AuthApiException, type SessionUser } from "../auth/auth.types";
import { RateLimitService } from "../auth/rate-limit.service";
import {
  ALLOWED_UPLOAD_FOLDERS,
  PRIVATE_UPLOAD_FOLDERS,
  SAFE_FILENAME_REGEX,
  detectFileSignature,
  getUploadRootDir,
  saveUploadedBuffer,
} from "../common/storage";

@Injectable()
export class UploadsService {
  constructor(
    @Inject(PRISMA_CLIENT) private readonly prisma: PrismaClient,
    private readonly authService: AuthService,
    private readonly rateLimitService: RateLimitService
  ) {}

  async handleUpload(
    user: SessionUser,
    file: Express.Multer.File | undefined,
    rawFolder: string | undefined
  ) {
    const rl = this.rateLimitService.checkRateLimit(
      `upload:${user.id}`,
      30,
      60_000
    );
    if (!rl.allowed) {
      throw new AuthApiException("Rate limit exceeded", 429);
    }

    const folder = String(rawFolder || "services").trim();
    if (
      PRIVATE_UPLOAD_FOLDERS.has(folder) &&
      user.role !== "PROVIDER" &&
      user.role !== "ADMIN" &&
      user.role !== "SUPER_ADMIN"
    ) {
      throw new AuthApiException(
        "Forbidden: insufficient permissions for verification upload",
        403
      );
    }

    if (!file) {
      throw new AuthApiException("No file provided", 400);
    }

    try {
      const stored = await saveUploadedBuffer({
        buffer: file.buffer,
        size: file.size,
        mimetype: file.mimetype,
        folder,
        ownerId: user.id,
      });
      return { file: stored };
    } catch (err) {
      const message = err instanceof Error ? err.message : "Upload failed";
      throw new AuthApiException(message, 400);
    }
  }

  private async verifyPrivateDocumentAccess(
    userId: string,
    userRole: string,
    targetPath: string,
    publicUrl: string
  ): Promise<boolean> {
    if (userRole === "ADMIN" || userRole === "SUPER_ADMIN") {
      return true;
    }
    if (userRole !== "PROVIDER") {
      return false;
    }

    try {
      const metaRaw = await readFile(`${targetPath}.meta.json`, "utf8");
      const meta = JSON.parse(metaRaw) as { ownerId?: string };
      if (meta.ownerId === userId) return true;
    } catch {
      // Fallback to DB ownership check if sidecar is absent
    }

    const dbUser = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { verificationDocUrl: true },
    });
    if (dbUser?.verificationDocUrl === publicUrl) {
      return true;
    }

    const req = await this.prisma.verificationRequest.findFirst({
      where: { documentUrl: publicUrl, userId },
      select: { id: true },
    });
    return Boolean(req);
  }

  async resolveDownload(segments: string[], sessionToken?: string) {
    if (!Array.isArray(segments) || segments.length !== 2) {
      throw new AuthApiException("Not found", 404);
    }

    const [folder, filename] = segments;
    if (
      !ALLOWED_UPLOAD_FOLDERS.has(folder) ||
      !SAFE_FILENAME_REGEX.test(filename)
    ) {
      throw new AuthApiException("Not found", 404);
    }

    const rootDir = path.resolve(getUploadRootDir());
    const targetPath = path.resolve(rootDir, folder, filename);
    if (!targetPath.startsWith(`${rootDir}${path.sep}`)) {
      throw new AuthApiException("Forbidden", 403);
    }

    const isPrivate = PRIVATE_UPLOAD_FOLDERS.has(folder);
    if (isPrivate) {
      if (!sessionToken) {
        throw new AuthApiException("Authentication required", 401);
      }
      const ctx = await this.authService.getSessionContextFromToken(
        sessionToken
      );
      if (!ctx) {
        throw new AuthApiException("Authentication required", 401);
      }
      const publicUrl = `/api/uploads/${folder}/${filename}`;
      const allowed = await this.verifyPrivateDocumentAccess(
        ctx.user.id,
        ctx.user.role,
        targetPath,
        publicUrl
      );
      if (!allowed) {
        throw new AuthApiException("Forbidden", 403);
      }
    }

    let fileStat;
    try {
      fileStat = await stat(targetPath);
    } catch {
      throw new AuthApiException("Not found", 404);
    }
    if (!fileStat.isFile()) {
      throw new AuthApiException("Not found", 404);
    }

    const headLen = Math.min(512, fileStat.size);
    const headBuf = Buffer.alloc(headLen);
    const fh = await open(targetPath, "r");
    try {
      await fh.read(headBuf, 0, headLen, 0);
    } finally {
      await fh.close();
    }

    const detected = detectFileSignature(headBuf);
    if (!detected) {
      throw new AuthApiException("Invalid stored file", 400);
    }

    const headers: Record<string, string> = {
      "Content-Type": detected.mimeType,
      "Content-Length": String(fileStat.size),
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

    return { targetPath, headers };
  }
}
