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
import { Roles } from "../auth/decorators/roles.decorator";
import { JwtSessionGuard } from "../auth/guards/jwt-session.guard";
import { OriginGuard } from "../auth/guards/origin.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { createApiLogger } from "../common/logger";
import { PayoutsService } from "./payouts.service";

@ApiTags("payouts")
@Controller("payouts")
export class PayoutsController {
  constructor(private readonly payoutsService: PayoutsService) {}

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
    createApiLogger("api.payouts", { requestId }).error({ err }, fallback);
    res.status(500).json({ error: fallback });
  }

  @Get()
  @UseGuards(JwtSessionGuard)
  @ApiOperation({ summary: "List commissions, payouts, and wallet summary" })
  async listPayouts(
    @CurrentAuth() auth: SessionContext,
    @Query("scope") scope: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.payoutsService.listPayouts(auth.user, scope);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to fetch wallet", req.requestId);
    }
  }

  @Post()
  @UseGuards(OriginGuard, JwtSessionGuard, RolesGuard)
  @Roles("PROVIDER", "ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Request a payout for unpaid commissions" })
  async requestPayout(
    @CurrentAuth() auth: SessionContext,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.payoutsService.requestPayout(auth.user, body);
      res.status(201).json(result);
    } catch (err) {
      this.handleError(res, err, "Payout request failed", req.requestId);
    }
  }

  @Patch()
  @UseGuards(OriginGuard, JwtSessionGuard, RolesGuard)
  @Roles("ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Mark a pending payout as PAID or REJECTED" })
  async processPayout(
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.payoutsService.processPayout(body);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to process payout", req.requestId);
    }
  }
}
