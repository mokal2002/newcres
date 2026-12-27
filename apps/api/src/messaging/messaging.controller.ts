import {
  Body,
  Controller,
  Get,
  HttpException,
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
import { MessagingService } from "./messaging.service";

@ApiTags("messages")
@Controller("messages")
@UseGuards(OriginGuard, JwtSessionGuard)
export class MessagingController {
  constructor(private readonly messagingService: MessagingService) {}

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
    createApiLogger("api.messages", { requestId }).error({ err }, fallback);
    res.status(500).json({ error: fallback });
  }

  @Get()
  @ApiOperation({ summary: "List conversations or get a conversation thread" })
  async listOrGetMessages(
    @CurrentAuth() auth: SessionContext,
    @Query("conversationId") conversationId: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.messagingService.listOrGetMessages(
        auth.user.id,
        conversationId
      );
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to load messages", req.requestId);
    }
  }

  @Post()
  @ApiOperation({ summary: "Send a message in a conversation" })
  async sendMessage(
    @CurrentAuth() auth: SessionContext,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.messagingService.sendMessage(auth.user, body);
      res.status(201).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to send message", req.requestId);
    }
  }
}
