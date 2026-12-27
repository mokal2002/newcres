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
import { BookingsService } from "./bookings.service";

@ApiTags("bookings")
@Controller("bookings")
@UseGuards(OriginGuard, JwtSessionGuard)
export class BookingsController {
  constructor(private readonly bookingsService: BookingsService) {}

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
    createApiLogger("api.bookings", { requestId }).error({ err }, fallback);
    res.status(500).json({ error: fallback });
  }

  @Get()
  @ApiOperation({ summary: "List bookings scoped by caller role" })
  async listBookings(
    @CurrentAuth() auth: SessionContext,
    @Query("scope") scope: string | undefined,
    @Query("status") status: string | undefined,
    @Query("page") page: string | undefined,
    @Query("pageSize") pageSize: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.bookingsService.listBookings(auth.user, {
        scope,
        status,
        page,
        pageSize,
      });
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to fetch bookings", req.requestId);
    }
  }

  @Post()
  @ApiOperation({ summary: "Create a new booking" })
  async createBooking(
    @CurrentAuth() auth: SessionContext,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.bookingsService.createBooking(
        auth.user,
        body,
        req.requestId
      );
      res.status(201).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to create booking", req.requestId);
    }
  }

  @Get(":id")
  @ApiOperation({ summary: "Get booking details, notifications, and access context" })
  async getBookingById(
    @CurrentAuth() auth: SessionContext,
    @Param("id") id: string,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.bookingsService.getBookingById(auth.user, id);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Failed to load booking details",
        req.requestId
      );
    }
  }

  @Patch(":id")
  @ApiOperation({ summary: "Update booking status, reschedule, or manage staff assignment" })
  async updateBooking(
    @CurrentAuth() auth: SessionContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.bookingsService.updateBooking(
        auth.user,
        id,
        body
      );
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to update booking", req.requestId);
    }
  }
}
