import {
  Body,
  Controller,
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
import type { Response } from "express";
import { type AuthRequest, type SessionContext } from "../auth/auth.types";
import { CurrentAuth } from "../auth/decorators/current-auth.decorator";
import { RequireRecent2FA } from "../auth/decorators/require-recent-2fa.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import { JwtSessionGuard } from "../auth/guards/jwt-session.guard";
import { OriginGuard } from "../auth/guards/origin.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { createApiLogger } from "../common/logger";
import { AdminFinanceService } from "./admin-finance.service";

@ApiTags("admin-finance")
@Controller("admin")
@UseGuards(JwtSessionGuard, RolesGuard)
export class AdminFinanceController {
  constructor(private readonly financeService: AdminFinanceService) {}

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
    createApiLogger("api.admin.finance", { requestId }).error(
      { err },
      fallback
    );
    res.status(500).json({ error: fallback });
  }

  @Get("finance")
  @Roles("ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "List transactions, wallets, payouts, or export CSV" })
  async getFinance(
    @Query("view") view: string | undefined,
    @Query("export") exportType: string | undefined,
    @Query("page") page: string | undefined,
    @Query("pageSize") pageSize: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.financeService.getFinance({
        view,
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
      this.handleError(
        res,
        err,
        "Failed to load finance data",
        req.requestId
      );
    }
  }

  @Post("finance")
  @Roles("SUPER_ADMIN")
  @RequireRecent2FA()
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Adjust user wallet balance (SUPER_ADMIN only)" })
  async adjustWallet(
    @CurrentAuth() auth: SessionContext,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.financeService.adjustWallet(auth.user, body);
      res.status(201).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Wallet adjustment failed",
        req.requestId
      );
    }
  }

  @Patch("finance")
  @Roles("ADMIN", "SUPER_ADMIN")
  @RequireRecent2FA()
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Verify payment manually or process provider payout" })
  async patchFinance(
    @CurrentAuth() auth: SessionContext,
    @Body()
    body: {
      paymentId?: string;
      payoutId?: string;
      status?: string;
      reference?: string;
    },
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.financeService.patchFinance(auth.user, body);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Finance update failed", req.requestId);
    }
  }

  @Get("refunds")
  @Roles("ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "List refund requests with reconciliation enrichment" })
  async listRefunds(
    @Query("page") page: string | undefined,
    @Query("pageSize") pageSize: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.financeService.listRefunds({ page, pageSize });
      res.status(200).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Failed to load refund requests",
        req.requestId
      );
    }
  }

  @Post("refunds")
  @Roles("ADMIN", "SUPER_ADMIN")
  @RequireRecent2FA()
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Create an admin refund request" })
  async createRefund(
    @CurrentAuth() auth: SessionContext,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.financeService.createRefund(auth.user, body);
      res.status(201).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Failed to create refund request",
        req.requestId
      );
    }
  }

  @Patch("refunds")
  @Roles("ADMIN", "SUPER_ADMIN")
  @RequireRecent2FA()
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Approve, reject, or process a refund request" })
  async processRefund(
    @CurrentAuth() auth: SessionContext,
    @Body()
    body: {
      id?: string;
      status?: string;
      adminNotes?: string;
      creditToWallet?: boolean;
    },
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.financeService.processRefund(auth.user, body);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Failed to process refund",
        req.requestId
      );
    }
  }
}
