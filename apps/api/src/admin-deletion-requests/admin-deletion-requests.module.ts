import { Inject, Injectable, Module } from "@nestjs/common";
import {
  Body,
  Controller,
  Get,
  HttpException,
  Patch,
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
import {
  buildPaginationMeta,
  logAdminAction,
  parsePaginationParams,
} from "../common/admin";
import { createApiLogger } from "../common/logger";

@Injectable()
export class AdminDeletionRequestsService {
  constructor(@Inject(PRISMA_CLIENT) private readonly prisma: PrismaClient) {}

  async listRequests(query: { page?: string; pageSize?: string }) {
    const { page, pageSize, skip, take } = parsePaginationParams(
      query.page,
      query.pageSize,
      { defaultPageSize: 20, maxPageSize: 100 }
    );

    const [requests, total] = await Promise.all([
      this.prisma.accountDeletionRequest.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take,
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              isActive: true,
            },
          },
        },
      }),
      this.prisma.accountDeletionRequest.count(),
    ]);

    return {
      requests,
      ...buildPaginationMeta(page, pageSize, total),
    };
  }

  async processRequest(
    admin: SessionUser,
    body: { id?: string; status?: string; reviewNotes?: string } | undefined
  ) {
    const id = body?.id;
    const status = body?.status;
    if (
      !id ||
      !status ||
      !["APPROVED", "REJECTED", "COMPLETED"].includes(status)
    ) {
      throw new AuthApiException("Invalid deletion decision", 400);
    }

    const { existing, updated } = await this.prisma.$transaction(async (tx) => {
      const current = await tx.accountDeletionRequest.findUnique({
        where: { id },
        include: {
          user: { select: { id: true, role: true, isActive: true } },
        },
      });
      if (!current) {
        throw new AuthApiException("Deletion request not found", 404);
      }

      if (current.userId === admin.id) {
        throw new AuthApiException(
          "Admins cannot delete their own active account",
          409
        );
      }

      if (
        (current.user.role === "ADMIN" || current.user.role === "SUPER_ADMIN") &&
        admin.role !== "SUPER_ADMIN"
      ) {
        throw new AuthApiException("Forbidden: insufficient permissions", 403);
      }

      const nextReq = await tx.accountDeletionRequest.update({
        where: { id },
        data: {
          status: status as "APPROVED" | "REJECTED" | "COMPLETED",
          reviewNotes: body?.reviewNotes ?? null,
          reviewedBy: admin.id,
          reviewedAt: new Date(),
        },
      });

      if (status === "COMPLETED" || status === "APPROVED") {
        await tx.user.update({
          where: { id: current.userId },
          data: { isActive: false },
        });
        await tx.session.updateMany({
          where: { userId: current.userId, revokedAt: null },
          data: { revokedAt: new Date(), revokedReason: "ACCOUNT_DEACTIVATED" },
        });
      }

      return { existing: current, updated: nextReq };
    });

    await logAdminAction(this.prisma, {
      adminId: admin.id,
      action: `ACCOUNT_DELETION_${status}`,
      entityType: "AccountDeletionRequest",
      entityId: id,
      newValues: { status, userId: existing.userId },
      reason: body?.reviewNotes ?? null,
    });

    return { request: updated };
  }
}

@ApiTags("admin-deletion-requests")
@Controller("admin/deletion-requests")
@UseGuards(JwtSessionGuard, RolesGuard)
@Roles("ADMIN", "SUPER_ADMIN")
export class AdminDeletionRequestsController {
  constructor(
    private readonly deletionService: AdminDeletionRequestsService
  ) {}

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
    createApiLogger("api.admin.deletion-requests", { requestId }).error(
      { err },
      fallback
    );
    res.status(500).json({ error: fallback });
  }

  @Get()
  @ApiOperation({ summary: "List account deletion requests" })
  async listRequests(
    @Query("page") page: string | undefined,
    @Query("pageSize") pageSize: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.deletionService.listRequests({
        page,
        pageSize,
      });
      res.status(200).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Failed to load deletion requests",
        req.requestId
      );
    }
  }

  @Patch()
  @RequireRecent2FA()
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Approve, complete, or reject account deletion request" })
  async processRequest(
    @CurrentAuth() auth: SessionContext,
    @Body()
    body: { id?: string; status?: string; reviewNotes?: string } | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.deletionService.processRequest(auth.user, body);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Failed to process deletion request",
        req.requestId
      );
    }
  }
}

@Module({
  controllers: [AdminDeletionRequestsController],
  providers: [AdminDeletionRequestsService],
})
export class AdminDeletionRequestsModule {}
