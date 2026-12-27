import {
  Body,
  Controller,
  HttpException,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { type AuthRequest, type SessionContext } from "../auth/auth.types";
import { CurrentAuth } from "../auth/decorators/current-auth.decorator";
import { JwtSessionGuard } from "../auth/guards/jwt-session.guard";
import { OriginGuard } from "../auth/guards/origin.guard";
import { createApiLogger } from "../common/logger";
import { RefundsService } from "./refunds.service";

@ApiTags("refunds")
@Controller("refunds")
export class RefundsController {
  constructor(private readonly refundsService: RefundsService) {}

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
    createApiLogger("api.refunds", { requestId }).error({ err }, fallback);
    res.status(500).json({ error: fallback });
  }

  @Post("request")
  @UseGuards(OriginGuard, JwtSessionGuard)
  @ApiOperation({ summary: "Submit a refund request for a paid booking" })
  async requestRefund(
    @CurrentAuth() auth: SessionContext,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.refundsService.requestRefund(auth.user, body);
      res.status(201).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to submit refund request", req.requestId);
    }
  }
}
