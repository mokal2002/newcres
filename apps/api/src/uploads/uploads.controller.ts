import { createReadStream } from "node:fs";
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpException,
  PayloadTooLargeException,
  Post,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { memoryStorage } from "multer";
import { type AuthRequest, type SessionContext } from "../auth/auth.types";
import { SESSION_COOKIE } from "../auth/cookie.util";
import { CurrentAuth } from "../auth/decorators/current-auth.decorator";
import { JwtSessionGuard } from "../auth/guards/jwt-session.guard";
import { OriginGuard } from "../auth/guards/origin.guard";
import { createApiLogger } from "../common/logger";
import { UploadsService } from "./uploads.service";

const PARSER_MAX_BYTES =
  Math.max(Number(process.env.UPLOAD_MAX_SIZE_MB || "5") + 1, 6) * 1024 * 1024;

@ApiTags("uploads")
@Controller()
export class UploadsController {
  constructor(private readonly uploadsService: UploadsService) {}

  private handleError(
    res: Response,
    err: unknown,
    fallback: string,
    requestId?: string
  ): void {
    if (
      err instanceof PayloadTooLargeException ||
      (err instanceof BadRequestException && /too large|size/i.test(err.message))
    ) {
      const maxMb = Number(process.env.UPLOAD_MAX_SIZE_MB || "5");
      res.status(400).json({ error: `File exceeds maximum size of ${maxMb}MB` });
      return;
    }
    if (err instanceof HttpException) {
      res.status(err.getStatus()).json(err.getResponse());
      return;
    }
    createApiLogger("api.uploads", { requestId }).error({ err }, fallback);
    res.status(500).json({ error: fallback });
  }

  @Post("upload")
  @UseGuards(OriginGuard, JwtSessionGuard)
  @UseInterceptors(
    FileInterceptor("file", {
      storage: memoryStorage(),
      limits: { fileSize: PARSER_MAX_BYTES, files: 1 },
    })
  )
  @ApiOperation({ summary: "Upload a validated image or verification PDF" })
  async uploadFile(
    @CurrentAuth() auth: SessionContext,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body("folder") folder: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.uploadsService.handleUpload(
        auth.user,
        file,
        folder
      );
      res.status(201).json(result);
    } catch (err) {
      this.handleError(res, err, "Upload failed", req.requestId);
    }
  }

  @Get("uploads/{*path}")
  @ApiOperation({ summary: "Stream an uploaded file with public/private policy" })
  async downloadFile(@Req() req: AuthRequest, @Res() res: Response) {
    try {
      const rawParam = (req.params as Record<string, unknown>)?.path;
      const segments = Array.isArray(rawParam)
        ? rawParam.map(String).filter(Boolean)
        : typeof rawParam === "string"
          ? rawParam.split("/").filter(Boolean)
          : [];
      const token = req.cookies?.[SESSION_COOKIE];

      const { targetPath, headers } = await this.uploadsService.resolveDownload(
        segments,
        token
      );

      for (const [key, val] of Object.entries(headers)) {
        res.setHeader(key, val);
      }

      const stream = createReadStream(targetPath);
      stream.on("error", (streamErr) => {
        createApiLogger("api.uploads", { requestId: req.requestId }).error(
          { err: streamErr },
          "File stream failed"
        );
        if (!res.headersSent) {
          res.status(404).json({ error: "Not found" });
        } else {
          res.destroy();
        }
      });
      stream.pipe(res);
    } catch (err) {
      this.handleError(res, err, "Not found", req.requestId);
    }
  }
}
