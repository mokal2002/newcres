import { Inject, Injectable, Module } from "@nestjs/common";
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { PrismaClient } from "@prisma/client";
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

@Injectable()
export class AdminSystemService {
  constructor(@Inject(PRISMA_CLIENT) private readonly prisma: PrismaClient) {}

  async getSystem(kind = "menus") {
    if (kind === "menus") {
      return {
        menus: await this.prisma.navigationMenu.findMany({
          orderBy: [{ location: "asc" }, { sortOrder: "asc" }],
        }),
      };
    }

    if (kind === "plugins") {
      const settings = await this.prisma.platformSetting.findMany({
        where: { key: { in: ["plugin_stripe", "plugin_smtp", "plugin_sms"] } },
      });
      const map = Object.fromEntries(settings.map((s) => [s.key, s.value]));
      return {
        integrations: [
          {
            key: "plugin_stripe",
            name: "Stripe Payments & Webhooks",
            configured: Boolean(process.env.STRIPE_SECRET_KEY),
            enabled:
              (map.plugin_stripe as { enabled?: boolean } | undefined)
                ?.enabled ?? Boolean(process.env.STRIPE_SECRET_KEY),
            details:
              "Configured via STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET environment variables.",
          },
          {
            key: "plugin_smtp",
            name: "SMTP Transactional Email",
            configured: Boolean(
              process.env.SMTP_HOST && process.env.SMTP_USER
            ),
            enabled:
              (map.plugin_smtp as { enabled?: boolean } | undefined)?.enabled ??
              Boolean(process.env.SMTP_HOST),
            details:
              "Configured via SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASS environment variables.",
          },
          {
            key: "plugin_sms",
            name: "SMS Notifications (Twilio)",
            configured: Boolean(process.env.TWILIO_ACCOUNT_SID),
            enabled:
              (map.plugin_sms as { enabled?: boolean } | undefined)?.enabled ??
              false,
            details:
              "Requires TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN environment variables for live SMS.",
          },
        ],
      };
    }

    if (kind === "sessions") {
      const now = new Date();
      const [activeCount, revokedCount, expiredCount] = await Promise.all([
        this.prisma.session.count({
          where: { revokedAt: null, expiresAt: { gt: now } },
        }),
        this.prisma.session.count({ where: { revokedAt: { not: null } } }),
        this.prisma.session.count({
          where: { revokedAt: null, expiresAt: { lte: now } },
        }),
      ]);
      return { activeCount, revokedCount, expiredCount };
    }

    throw new AuthApiException("Unknown system kind", 400);
  }

  async postSystem(admin: SessionUser, body: Record<string, unknown> | undefined) {
    if (body?.kind === "menu") {
      const href = String(body.href || "").trim();
      if (!href.startsWith("/") && !href.startsWith("https://")) {
        throw new AuthApiException(
          "Menu link must start with / or https://",
          400
        );
      }
      const menu = await this.prisma.navigationMenu.create({
        data: {
          label: String(body.label || ""),
          href,
          location: String(body.location || "HEADER"),
          sortOrder: Number(body.sortOrder || 0),
          roleScope: String(body.roleScope || "ALL"),
        },
      });
      await logAdminAction(this.prisma, {
        adminId: admin.id,
        action: "CREATE_MENU_ITEM",
        entityType: "NavigationMenu",
        entityId: menu.id,
      });
      return { status: 201, body: { menu } };
    }

    if (body?.kind === "revalidate") {
      throw new AuthApiException(
        "Use /api/admin/system/revalidate for Next.js cache revalidation",
        400
      );
    }

    if (body?.kind === "cleanup-sessions") {
      if (admin.role !== "SUPER_ADMIN") {
        throw new AuthApiException("Forbidden: insufficient permissions", 403);
      }
      const limit = Number(body.limit || 500);
      const now = new Date();
      const revokedCutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      const candidates = await this.prisma.session.findMany({
        where: {
          OR: [
            { expiresAt: { lt: now } },
            { revokedAt: { lt: revokedCutoff } },
          ],
        },
        select: { id: true },
        take: Math.min(Math.max(limit, 1), 1000),
      });
      let deleted = 0;
      if (candidates.length > 0) {
        const res = await this.prisma.session.deleteMany({
          where: { id: { in: candidates.map((c) => c.id) } },
        });
        deleted = res.count;
      }

      await logAdminAction(this.prisma, {
        adminId: admin.id,
        action: "CLEANUP_EXPIRED_SESSIONS",
        entityType: "Session",
        newValues: { deleted },
      });
      return { status: 200, body: { ok: true, deleted } };
    }

    throw new AuthApiException("Invalid system action", 400);
  }

  async patchSystem(
    admin: SessionUser,
    body: Record<string, unknown> | undefined
  ) {
    if (body?.kind === "menu") {
      const id = typeof body.id === "string" ? body.id : undefined;
      if (!id) {
        throw new AuthApiException("id required", 400);
      }
      const menu = await this.prisma.navigationMenu.update({
        where: { id },
        data: { isVisible: body.isVisible as boolean },
      });
      return { menu };
    }

    if (body?.kind === "plugin") {
      if (admin.role !== "SUPER_ADMIN") {
        throw new AuthApiException("Forbidden: insufficient permissions", 403);
      }
      const key = String(body.key || "");
      if (!key.startsWith("plugin_")) {
        throw new AuthApiException("Invalid plugin key", 400);
      }
      await this.prisma.platformSetting.upsert({
        where: { key },
        create: { key, value: { enabled: Boolean(body.enabled) } },
        update: { value: { enabled: Boolean(body.enabled) } },
      });
      await logAdminAction(this.prisma, {
        adminId: admin.id,
        action: "TOGGLE_INTEGRATION",
        entityType: "PlatformSetting",
        entityId: key,
        newValues: { enabled: Boolean(body.enabled) },
      });
      return { ok: true };
    }

    throw new AuthApiException("Invalid kind", 400);
  }

  async deleteMenu(id?: string) {
    if (!id) {
      throw new AuthApiException("id required", 400);
    }
    await this.prisma.navigationMenu.delete({ where: { id } });
    return { deleted: true };
  }
}

@ApiTags("admin-system")
@Controller("admin/system")
@UseGuards(JwtSessionGuard, RolesGuard)
@Roles("ADMIN", "SUPER_ADMIN")
export class AdminSystemController {
  constructor(private readonly systemService: AdminSystemService) {}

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
    createApiLogger("api.admin.system", { requestId }).error(
      { err },
      fallback
    );
    res.status(500).json({ error: fallback });
  }

  @Get()
  @ApiOperation({ summary: "Get navigation menus, plugins, or session counts" })
  async getSystem(
    @Query("kind") kind: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.systemService.getSystem(kind);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to load system data", req.requestId);
    }
  }

  @Post()
  @RequireRecent2FA()
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Create menu item or run session cleanup (SUPER_ADMIN)" })
  async postSystem(
    @CurrentAuth() auth: SessionContext,
    @Body() body: Record<string, unknown> | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.systemService.postSystem(auth.user, body);
      res.status(result.status).json(result.body);
    } catch (err) {
      this.handleError(res, err, "System action failed", req.requestId);
    }
  }

  @Patch()
  @RequireRecent2FA()
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Toggle menu visibility or integration plugin (SUPER_ADMIN)" })
  async patchSystem(
    @CurrentAuth() auth: SessionContext,
    @Body() body: Record<string, unknown> | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.systemService.patchSystem(auth.user, body);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Update failed", req.requestId);
    }
  }

  @Delete()
  @RequireRecent2FA()
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Delete a navigation menu item" })
  async deleteMenu(
    @Query("id") id: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.systemService.deleteMenu(id);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Delete failed", req.requestId);
    }
  }
}

@Module({
  controllers: [AdminSystemController],
  providers: [AdminSystemService],
})
export class AdminSystemModule {}
