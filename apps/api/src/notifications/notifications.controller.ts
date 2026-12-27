import {
  Body,
  Controller,
  Get,
  HttpException,
  Patch,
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
import { NotificationsService } from "./notifications.service";

@ApiTags("notifications")
@Controller("notifications")
@UseGuards(OriginGuard, JwtSessionGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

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
    createApiLogger("api.notifications", { requestId }).error(
      { err },
      fallback
    );
    res.status(500).json({ error: fallback });
  }

  @Get()
  @ApiOperation({ summary: "List latest 30 notifications and unread count" })
  async listNotifications(
    @CurrentAuth() auth: SessionContext,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.notificationsService.listNotifications(
        auth.user.id
      );
      res.status(200).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Failed to fetch notifications",
        req.requestId
      );
    }
  }

  @Patch()
  @ApiOperation({ summary: "Mark one or all notifications as read" })
  async markRead(
    @CurrentAuth() auth: SessionContext,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.notificationsService.markRead(
        auth.user.id,
        body
      );
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to mark read", req.requestId);
    }
  }
}
