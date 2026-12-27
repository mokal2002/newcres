import {
  Body,
  Controller,
  Get,
  HttpException,
  Param,
  Patch,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { type AuthRequest, type SessionContext } from "../auth/auth.types";
import { CurrentAuth } from "../auth/decorators/current-auth.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import { JwtSessionGuard } from "../auth/guards/jwt-session.guard";
import { OriginGuard } from "../auth/guards/origin.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { createApiLogger } from "../common/logger";
import { AdminOversightService } from "./admin-oversight.service";

@ApiTags("admin-oversight")
@Controller("admin")
@UseGuards(JwtSessionGuard, RolesGuard)
@Roles("ADMIN", "SUPER_ADMIN")
export class AdminOversightController {
  constructor(private readonly oversightService: AdminOversightService) {}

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
    createApiLogger("api.admin.oversight", { requestId }).error(
      { err },
      fallback
    );
    res.status(500).json({ error: fallback });
  }

  @Get("overview")
  @ApiOperation({ summary: "Get admin dashboard overview metrics and queues" })
  async getOverview(
    @Query("range") range: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.oversightService.getOverview(range);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Failed to load admin overview",
        req.requestId
      );
    }
  }

  @Get("audit-logs")
  @ApiOperation({ summary: "List immutable admin audit logs" })
  async getAuditLogs(
    @Query("entityType") entityType: string | undefined,
    @Query("page") page: string | undefined,
    @Query("pageSize") pageSize: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.oversightService.getAuditLogs({
        entityType,
        page,
        pageSize,
      });
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to load audit logs", req.requestId);
    }
  }

  @Get("reports")
  @ApiOperation({ summary: "Generate JSON or CSV admin reports" })
  async getReports(
    @Query("type") type: string | undefined,
    @Query("export") exportType: string | undefined,
    @Query("page") page: string | undefined,
    @Query("pageSize") pageSize: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.oversightService.getReports({
        type,
        exportType,
        page,
        pageSize,
      });
      if (result.kind === "csv") {
        res
          .status(200)
          .setHeader("Content-Type", "text/csv; charset=utf-8")
          .setHeader(
            "Content-Disposition",
            `attachment; filename="${result.filename}"`
          )
          .send(result.csv);
        return;
      }
      res.status(200).json(result.body);
    } catch (err) {
      this.handleError(res, err, "Failed to generate report", req.requestId);
    }
  }

  @Get("providers/:id")
  @ApiOperation({ summary: "Get detailed provider dossier for admins" })
  async getProviderDetail(
    @Param("id") id: string,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.oversightService.getProviderDetail(id);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Failed to load provider details",
        req.requestId
      );
    }
  }

  @Get("abuse-reports")
  @ApiOperation({ summary: "List abuse reports" })
  async listAbuseReports(
    @Query("page") page: string | undefined,
    @Query("pageSize") pageSize: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.oversightService.listAbuseReports({
        page,
        pageSize,
      });
      res.status(200).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Failed to load abuse reports",
        req.requestId
      );
    }
  }

  @Patch("abuse-reports")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Update abuse report moderation status" })
  async updateAbuseReport(
    @CurrentAuth() auth: SessionContext,
    @Body() body: { id?: string; status?: string; adminNotes?: string } | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.oversightService.updateAbuseReport(
        auth.user.id,
        body
      );
      res.status(200).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Failed to update abuse report",
        req.requestId
      );
    }
  }
}
