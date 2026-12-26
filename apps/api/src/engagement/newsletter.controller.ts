import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { createApiLogger } from "../common/logger";
import { AuthApiException, type AuthRequest } from "../auth/auth.types";
import { OriginGuard } from "../auth/guards/origin.guard";
import { RateLimitService } from "../auth/rate-limit.service";
import { EngagementService } from "./engagement.service";

@ApiTags("newsletter")
@Controller("newsletter")
@UseGuards(OriginGuard)
export class NewsletterController {
  constructor(
    private readonly engagement: EngagementService,
    private readonly rateLimit: RateLimitService
  ) {}

  @Post()
  @HttpCode(200)
  @ApiOperation({ summary: "Subscribe to Crescent newsletter updates" })
  async subscribe(
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const ip = this.rateLimit.getClientIpFromHeaders(req.headers);
      const result = await this.engagement.subscribeNewsletter({
        body,
        ip,
        requestId: req.requestId,
      });
      res.status(200).json(result);
    } catch (err) {
      if (err instanceof AuthApiException) {
        res.status(err.getStatus()).json(err.getResponse());
        return;
      }
      createApiLogger("api.newsletter", { requestId: req.requestId }).error(
        { err },
        "POST /api/v1/newsletter error"
      );
      res.status(500).json({ error: "Subscription failed" });
    }
  }

  @Get()
  @ApiOperation({ summary: "Unsubscribe an email via query parameter" })
  async unsubscribe(
    @Query("unsubscribe") email: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const result = await this.engagement.unsubscribeNewsletter(email);
      res.status(200).json(result);
    } catch (err) {
      if (err instanceof AuthApiException) {
        res.status(err.getStatus()).json(err.getResponse());
        return;
      }
      createApiLogger("api.newsletter", { requestId: req.requestId }).error(
        { err },
        "GET /api/v1/newsletter error"
      );
      res.status(500).json({ error: "Unsubscribe failed" });
    }
  }
}
