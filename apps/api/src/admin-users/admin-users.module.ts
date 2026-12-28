import { Inject, Injectable, Module } from "@nestjs/common";
import {
  Body,
  Controller,
  Get,
  HttpException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Prisma, PrismaClient, UserRole } from "@prisma/client";
import type { Response } from "express";
import { z } from "zod";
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
import {
  buildPaginationMeta,
  logAdminAction,
  parsePaginationParams,
} from "../common/admin";
import { createApiLogger } from "../common/logger";

const updateUserSchema = z.object({
  userId: z.string().min(1),
  role: z
    .enum(["CUSTOMER", "PROVIDER", "STAFF", "ADMIN", "SUPER_ADMIN"])
    .optional(),
  isVerifiedProvider: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

@Injectable()
export class AdminUsersService {
  constructor(@Inject(PRISMA_CLIENT) private readonly prisma: PrismaClient) {}

  async listUsers(query: {
    q?: string;
    role?: string;
    page?: string;
    pageSize?: string;
  }) {
    const q = query.q?.trim() || "";
    const role = query.role?.trim() || "";
    const { page, pageSize, skip, take } = parsePaginationParams(
      query.page,
      query.pageSize,
      { defaultPageSize: 20, maxPageSize: 100 }
    );

    const where: Prisma.UserWhereInput = {};
    if (
      role &&
      ["CUSTOMER", "PROVIDER", "STAFF", "ADMIN", "SUPER_ADMIN"].includes(role)
    ) {
      where.role = role as UserRole;
    }
    if (q) {
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        { businessName: { contains: q, mode: "insensitive" } },
      ];
    }

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          businessName: true,
          city: true,
          phone: true,
          isVerifiedProvider: true,
          isActive: true,
          walletBalance: true,
          createdAt: true,
          _count: {
            select: {
              services: true,
              customerBookings: true,
              providerBookings: true,
            },
          },
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      users,
      ...buildPaginationMeta(page, pageSize, total),
    };
  }

  async updateUser(admin: SessionUser, body: unknown, requestId?: string) {
    const parsed = updateUserSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException("Invalid user update", 400);
    }

    const { userId, ...updates } = parsed.data;
    if (
      userId === admin.id &&
      (updates.isActive === false ||
        (updates.role && updates.role !== admin.role))
    ) {
      throw new AuthApiException(
        "Admins cannot suspend or demote their own account",
        409
      );
    }

    const { existing, updated } = await this.prisma.$transaction(async (tx) => {
      const current = await tx.user.findUnique({
        where: { id: userId },
        select: { role: true, isVerifiedProvider: true, isActive: true },
      });
      if (!current) {
        throw new AuthApiException("User not found", 404);
      }

      if (
        (updates.role !== undefined ||
          current.role === "ADMIN" ||
          current.role === "SUPER_ADMIN") &&
        admin.role !== "SUPER_ADMIN"
      ) {
        throw new AuthApiException("Forbidden: insufficient permissions", 403);
      }

      const nextUser = await tx.user.update({
        where: { id: userId },
        data: updates,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          isVerifiedProvider: true,
          isActive: true,
        },
      });

      if (updates.isActive === false) {
        await tx.session.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date(), revokedReason: "ACCOUNT_SUSPENDED" },
        });
      } else if (updates.role !== undefined && updates.role !== current.role) {
        await tx.session.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date(), revokedReason: "ROLE_CHANGED" },
        });
      }

      return { existing: current, updated: nextUser };
    });

    const log = createApiLogger("api.admin.users", { requestId });
    if (updates.isActive === false) {
      log.info(
        { event: "account_suspended", userId, adminId: admin.id },
        "User account suspended"
      );
    } else if (updates.role !== undefined && updates.role !== existing.role) {
      log.info(
        {
          event: "user_role_changed",
          userId,
          adminId: admin.id,
          previousRole: existing.role,
          newRole: updates.role,
        },
        "User role changed and sessions revoked"
      );
    }

    await logAdminAction(this.prisma, {
      adminId: admin.id,
      action: "UPDATE_USER",
      entityType: "User",
      entityId: userId,
      previousValues: existing,
      newValues: updates,
    });

    return { user: updated };
  }

  async resetUserTotp(
    actor: SessionUser,
    targetUserId: string,
    requestId?: string
  ) {
    if (actor.role !== "SUPER_ADMIN") {
      throw new AuthApiException(
        "Only SUPER_ADMIN can reset administrator two-factor authentication",
        403
      );
    }

    const target = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, email: true, role: true, totpEnabled: true },
    });
    if (!target) {
      throw new AuthApiException("User not found", 404);
    }
    if (target.role !== "ADMIN") {
      throw new AuthApiException(
        "Administrative 2FA reset is only permitted for ADMIN accounts. Use the break-glass CLI procedure for SUPER_ADMIN recovery.",
        403
      );
    }

    const revokedSessions = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: target.id },
        data: {
          totpEnabled: false,
          totpSecretEncrypted: null,
          totpEnrolledAt: null,
          totpLastUsedStep: null,
        },
      });
      await tx.userRecoveryCode.deleteMany({ where: { userId: target.id } });
      const revoked = await tx.session.updateMany({
        where: { userId: target.id, revokedAt: null },
        data: {
          revokedAt: new Date(),
          revokedReason: "TOTP_RESET_BY_SUPER_ADMIN",
        },
      });
      await tx.auditLog.create({
        data: {
          adminId: actor.id,
          action: "TOTP_RESET_BY_SUPER_ADMIN",
          entityType: "User",
          entityId: target.id,
          newValues: { revokedSessions: revoked.count },
        },
      });
      return revoked.count;
    });

    createApiLogger("api.admin.users", { requestId }).info(
      {
        event: "totp_reset_by_super_admin",
        targetUserId: target.id,
        actorId: actor.id,
        revokedSessions,
      },
      "SUPER_ADMIN reset ADMIN TOTP configuration"
    );

    return { ok: true, revokedSessions };
  }
}

@ApiTags("admin-users")
@Controller("admin/users")
@UseGuards(JwtSessionGuard, RolesGuard)
@Roles("ADMIN", "SUPER_ADMIN")
export class AdminUsersController {
  constructor(private readonly usersService: AdminUsersService) {}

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
    createApiLogger("api.admin.users", { requestId }).error({ err }, fallback);
    res.status(500).json({ error: fallback });
  }

  @Get()
  @ApiOperation({ summary: "List and search marketplace users" })
  async listUsers(
    @Query("q") q: string | undefined,
    @Query("role") role: string | undefined,
    @Query("page") page: string | undefined,
    @Query("pageSize") pageSize: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.usersService.listUsers({
        q,
        role,
        page,
        pageSize,
      });
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to load users", req.requestId);
    }
  }

  @Patch()
  @RequireRecent2FA()
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Update user role, verification, or active status" })
  async updateUser(
    @CurrentAuth() auth: SessionContext,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.usersService.updateUser(
        auth.user,
        body,
        req.requestId
      );
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to update user", req.requestId);
    }
  }

  @Post(":id/reset-2fa")
  @Roles("SUPER_ADMIN")
  @RequireRecent2FA()
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Reset an ADMIN user's TOTP 2FA (SUPER_ADMIN only)" })
  async resetUserTotp(
    @CurrentAuth() auth: SessionContext,
    @Param("id") id: string,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.usersService.resetUserTotp(
        auth.user,
        id,
        req.requestId
      );
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to reset user 2FA", req.requestId);
    }
  }
}

@Module({
  controllers: [AdminUsersController],
  providers: [AdminUsersService],
})
export class AdminUsersModule {}
