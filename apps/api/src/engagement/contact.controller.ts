import { Body, Controller, Post, Req, Res, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { createApiLogger } from "../common/logger";
import { AuthApiException, type AuthRequest } from "../auth/auth.types";
import { OriginGuard } from "../auth/guards/origin.guard";
import { RateLimitService } from "../auth/rate-limit.service";
import { EngagementService } from "./engagement.service";

@ApiTags("contact")
@Controller("contact")
@UseGuards(OriginGuard)
export class ContactController {
  constructor(
    private readonly engagement: EngagementService,
    private readonly rateLimit: RateLimitService
  ) {}

  @Post()
  @ApiOperation({ summary: "Submit a public contact inquiry" })
  async create(
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const ip = this.rateLimit.getClientIpFromHeaders(req.headers);
      const result = await this.engagement.submitContact({
        body,
        ip,
        requestId: req.requestId,
      });
      res.status(201).json(result);
    } catch (err) {
      if (err instanceof AuthApiException) {
        res.status(err.getStatus()).json(err.getResponse());
        return;
      }
      createApiLogger("api.contact", { requestId: req.requestId }).error(
        { err },
        "POST /api/v1/contact error"
      );
      res.status(500).json({ error: "Failed to submit inquiry" });
    }
  }
}
