import { Inject, Injectable, Module } from "@nestjs/common";
import {
  Body,
  Controller,
  Get,
  HttpException,
  Put,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Prisma, PrismaClient } from "@prisma/client";
import type { Response } from "express";
import {
  AuthApiException,
  type AuthRequest,
  type SessionContext,
  type SessionUser,
} from "../auth/auth.types";
import { PRISMA_CLIENT } from "../auth/auth.service";
import { CurrentAuth } from "../auth/decorators/current-auth.decorator";
import { RequireRecent2FA } from "../auth/decorators/require-recent-2fa.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import { JwtSessionGuard } from "../auth/guards/jwt-session.guard";
import { OriginGuard } from "../auth/guards/origin.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { logAdminAction } from "../common/admin";
import { createApiLogger } from "../common/logger";

const SENSITIVE_KEY_PATTERN = /secret|password|token|api_key|apikey/i;

@Injectable()
export class AdminSettingsService {
  constructor(@Inject(PRISMA_CLIENT) private readonly prisma: PrismaClient) {}

  async getSettings() {
    const settings = await this.prisma.platformSetting.findMany({
      orderBy: { key: "asc" },
    });
    const safeEntries = settings
      .filter(
        (s) =>
          s.key !== "newsletter_subscribers" &&
          !SENSITIVE_KEY_PATTERN.test(s.key)
      )
      .map((s) => [s.key, s.value]);
    return {
      settings: Object.fromEntries(safeEntries),
    };
  }

  async updateSettings(
    admin: SessionUser,
    body: Record<string, unknown> | undefined
  ) {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new AuthApiException("Invalid settings payload", 400);
    }

    const keys = Object.keys(body);
    if (keys.length === 0) {
      return { ok: true };
    }

    if (keys.includes("newsletter_subscribers")) {
      throw new AuthApiException(
        "Use newsletter endpoints to manage subscribers.",
        400
      );
    }

    if (
      (body.commissionRate !== undefined ||
        keys.some((k) => k.startsWith("plugin_"))) &&
      admin.role !== "SUPER_ADMIN"
    ) {
      throw new AuthApiException("Forbidden: insufficient permissions", 403);
    }

    if (body.commissionRate !== undefined) {
      const rateObj = body.commissionRate as { rate?: unknown } | number;
      const rawRate =
        typeof rateObj === "number" ? rateObj : Number(rateObj?.rate);
      if (!Number.isFinite(rawRate) || rawRate < 0 || rawRate > 100) {
        throw new AuthApiException(
          "commissionRate must be between 0 and 100.",
          400
        );
      }
    }

    const entries = Object.entries(body);
    await this.prisma.$transaction(
      entries.map(([key, value]) =>
        this.prisma.platformSetting.upsert({
          where: { key },
          create: { key, value: value as Prisma.InputJsonValue },
          update: { value: value as Prisma.InputJsonValue },
        })
      )
    );

    await logAdminAction(this.prisma, {
      adminId: admin.id,
      action: "UPDATE_PLATFORM_SETTINGS",
      entityType: "PlatformSetting",
      entityId: entries.map(([k]) => k).join(","),
      newValues: body,
    });

    return { ok: true };
  }
}

@ApiTags("admin-settings")
@Controller("admin/settings")
@UseGuards(JwtSessionGuard, RolesGuard)
@Roles("ADMIN", "SUPER_ADMIN")
export class AdminSettingsController {
  constructor(private readonly settingsService: AdminSettingsService) {}

  private handleError(
    res: Response,
    err: unknown,
    fallback: string,
    requestId?: string
  ): void {
    if (err instanceof HttpException) {
      res.status(err.getStatus()).json(err.getResponse());
      return;
    }
    createApiLogger("api.admin.settings", { requestId }).error(
      { err },
      fallback
    );
    res.status(500).json({ error: fallback });
  }

  @Get()
  @ApiOperation({ summary: "Get platform settings" })
  async getSettings(@Req() req: AuthRequest, @Res() res: Response) {
    try {
      const result = await this.settingsService.getSettings();
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to load settings", req.requestId);
    }
  }

  @Put()
  @RequireRecent2FA()
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Update platform settings" })
  async updateSettings(
    @CurrentAuth() auth: SessionContext,
    @Body() body: Record<string, unknown> | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.settingsService.updateSettings(auth.user, body);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to save settings", req.requestId);
    }
  }
}

@Module({
  controllers: [AdminSettingsController],
  providers: [AdminSettingsService],
})
export class AdminSettingsModule {}
