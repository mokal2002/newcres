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
import { OffersService } from "./offers.service";

@ApiTags("offers")
@Controller("offers")
@UseGuards(OriginGuard)
export class OffersController {
  constructor(private readonly offersService: OffersService) {}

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
    createApiLogger("api.offers", { requestId }).error({ err }, fallback);
    res.status(500).json({ error: fallback });
  }

  @Get()
  @ApiOperation({ summary: "List customer service offers and provider quotes" })
  async list(@Req() req: AuthRequest, @Res() res: Response): Promise<void> {
    try {
      const result = await this.offersService.list();
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to load offers", req.requestId);
    }
  }

  @Post()
  @UseGuards(JwtSessionGuard)
  @ApiOperation({ summary: "Create a service offer or submit a provider quote" })
  async create(
    @CurrentAuth() auth: SessionContext,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const result = await this.offersService.createOfferOrQuote(
        auth.user,
        body
      );
      if (result.kind === "quote") {
        res.status(201).json({ quote: result.quote });
        return;
      }
      res.status(201).json({ offer: result.offer });
    } catch (err) {
      this.handleError(res, err, "Operation failed", req.requestId);
    }
  }
}
