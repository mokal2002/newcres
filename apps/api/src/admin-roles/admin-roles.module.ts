import { Inject, Injectable, Module } from "@nestjs/common";
import {
  Body,
  Controller,
  Get,
  HttpException,
  Patch,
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

const DEFAULT_ROLE_PERMISSIONS: Record<string, string[]> = {
  CUSTOMER: [
    "browse_services",
    "create_bookings",
    "post_offers",
    "write_reviews",
    "manage_own_profile",
  ],
  PROVIDER: [
    "manage_services",
    "manage_staff",
    "accept_bookings",
    "request_payouts",
    "reply_reviews",
  ],
  STAFF: ["view_assigned_bookings", "update_job_status"],
  ADMIN: [
    "manage_users",
    "manage_services",
    "manage_categories",
    "manage_bookings",
    "manage_finance",
    "manage_cms",
    "manage_marketing",
    "manage_settings",
    "view_audit_logs",
  ],
  SUPER_ADMIN: [
    "manage_users",
    "manage_roles",
    "manage_services",
    "manage_categories",
    "manage_bookings",
    "manage_finance",
    "adjust_wallets",
    "manage_cms",
    "manage_marketing",
    "manage_settings",
    "manage_system",
    "view_audit_logs",
  ],
};

@Injectable()
export class AdminRolesService {
  constructor(@Inject(PRISMA_CLIENT) private readonly prisma: PrismaClient) {}

  async listRoles() {
    const stored = await this.prisma.rolePermission.findMany();
    const map = new Map(stored.map((r) => [r.role, r.permissions]));
    const roles = [
      "CUSTOMER",
      "PROVIDER",
      "STAFF",
      "ADMIN",
      "SUPER_ADMIN",
    ].map((role) => ({
      role,
      permissions: map.get(role) ?? DEFAULT_ROLE_PERMISSIONS[role],
    }));
    return { roles };
  }

  async updateRolePermissions(
    adminId: string,
    body: { role?: string; permissions?: unknown } | undefined
  ) {
    const role = body?.role;
    const permissions = body?.permissions;
    if (
      !role ||
      !["CUSTOMER", "PROVIDER", "STAFF", "ADMIN", "SUPER_ADMIN"].includes(
        role
      ) ||
      !Array.isArray(permissions) ||
      permissions.some((p) => typeof p !== "string" || !p.trim())
    ) {
      throw new AuthApiException("Invalid role permissions payload", 400);
    }

    const updated = await this.prisma.rolePermission.upsert({
      where: { role },
      create: { role, permissions: permissions as string[] },
      update: { permissions: permissions as string[] },
    });

    await logAdminAction(this.prisma, {
      adminId,
      action: "UPDATE_ROLE_PERMISSIONS",
      entityType: "RolePermission",
      entityId: role,
      newValues: { permissions },
    });

    return { rolePermission: updated };
  }
}

@ApiTags("admin-roles")
@Controller("admin/roles")
@UseGuards(JwtSessionGuard, RolesGuard)
export class AdminRolesController {
  constructor(private readonly rolesService: AdminRolesService) {}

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
    createApiLogger("api.admin.roles", { requestId }).error({ err }, fallback);
    res.status(500).json({ error: fallback });
  }

  @Get()
  @Roles("ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "List role permissions matrix" })
  async listRoles(@Req() req: AuthRequest, @Res() res: Response) {
    try {
      const result = await this.rolesService.listRoles();
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to load roles", req.requestId);
    }
  }

  @Patch()
  @Roles("SUPER_ADMIN")
  @RequireRecent2FA()
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Update permissions for a role (SUPER_ADMIN only)" })
  async updateRolePermissions(
    @CurrentAuth() auth: SessionContext,
    @Body() body: { role?: string; permissions?: unknown } | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.rolesService.updateRolePermissions(
        auth.user.id,
        body
      );
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to update role permissions", req.requestId);
    }
  }
}

@Module({
  controllers: [AdminRolesController],
  providers: [AdminRolesService],
})
export class AdminRolesModule {}
