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
import type { Response } from "express";
import { type AuthRequest, type SessionContext } from "../auth/auth.types";
import { CurrentAuth } from "../auth/decorators/current-auth.decorator";
import { JwtSessionGuard } from "../auth/guards/jwt-session.guard";
import { OriginGuard } from "../auth/guards/origin.guard";
import { createApiLogger } from "../common/logger";
import { ReviewsService } from "./reviews.service";

@ApiTags("reviews")
@Controller("reviews")
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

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
    createApiLogger("api.reviews", { requestId }).error({ err }, fallback);
    res.status(500).json({ error: fallback });
  }

  @Get()
  @ApiOperation({ summary: "List public or filtered service reviews" })
  async listReviews(
    @Query("serviceId") serviceId: string | undefined,
    @Query("providerId") providerId: string | undefined,
    @Query("scope") scope: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.reviewsService.listReviews({
        serviceId,
        providerId,
        scope,
      });
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to fetch reviews", req.requestId);
    }
  }

  @Post()
  @UseGuards(OriginGuard, JwtSessionGuard)
  @ApiOperation({ summary: "Submit a review for a completed booking" })
  async createReview(
    @CurrentAuth() auth: SessionContext,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.reviewsService.createReview(auth.user, body);
      res.status(201).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to submit review", req.requestId);
    }
  }

  @Patch(":id")
  @UseGuards(OriginGuard, JwtSessionGuard)
  @ApiOperation({ summary: "Provider reply or admin moderation of a review" })
  async updateReview(
    @CurrentAuth() auth: SessionContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.reviewsService.updateReview(
        auth.user,
        id,
        body
      );
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to update review", req.requestId);
    }
  }
}
