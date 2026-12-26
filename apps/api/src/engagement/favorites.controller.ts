import {
  Body,
  Controller,
  Get,
  HttpCode,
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

@ApiTags("favorites")
@Controller("favorites")
@UseGuards(OriginGuard, JwtSessionGuard)
export class FavoritesController {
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
    createApiLogger("api.favorites", { requestId }).error({ err }, fallback);
    res.status(500).json({ error: fallback });
  }

  @Get()
  @ApiOperation({ summary: "List current user's favorite services and providers" })
  async list(
    @CurrentAuth() auth: SessionContext,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const result = await this.engagement.listFavorites(auth.user.id);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to load favorites", req.requestId);
    }
  }

  @Post()
  @HttpCode(200)
  @ApiOperation({ summary: "Toggle favorite on a service or provider" })
  async toggle(
    @CurrentAuth() auth: SessionContext,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const result = await this.engagement.toggleFavorite(auth.user.id, body);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to toggle favorite", req.requestId);
    }
  }
}
