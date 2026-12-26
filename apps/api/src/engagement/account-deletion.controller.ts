import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { createApiLogger } from "../common/logger";
import {
  AuthApiException,
  type AuthRequest,
  type SessionContext,
} from "../auth/auth.types";
import { CurrentAuth } from "../auth/decorators/current-auth.decorator";
import { JwtSessionGuard } from "../auth/guards/jwt-session.guard";
import { OriginGuard } from "../auth/guards/origin.guard";
import { EngagementService } from "./engagement.service";

@ApiTags("account")
@Controller("account/deletion-request")
@UseGuards(OriginGuard, JwtSessionGuard)
export class AccountDeletionController {
  constructor(private readonly engagement: EngagementService) {}

  private handleError(
    res: Response,
    err: unknown,
    fallback: string,
    requestId?: string
  ): void {
    if (err instanceof AuthApiException) {
      res.status(err.getStatus()).json(err.getResponse());
      return;
    }
    createApiLogger("api.account.deletion-request", { requestId }).error(
      { err },
      fallback
    );
    res.status(500).json({ error: fallback });
  }

  @Get()
  @ApiOperation({ summary: "List current user's account deletion requests" })
  async list(
    @CurrentAuth() auth: SessionContext,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const result = await this.engagement.listDeletionRequests(auth.user.id);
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

  @Post()
  @ApiOperation({ summary: "Submit an account deletion request" })
  async create(
    @CurrentAuth() auth: SessionContext,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const result = await this.engagement.createDeletionRequest(auth.user, body);
      res.status(201).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Failed to submit deletion request",
        req.requestId
      );
    }
  }
}
