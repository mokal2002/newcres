import {
  Body,
  Controller,
  Delete,
  Get,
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
import { createApiLogger } from "../common/logger";
import { EntitlementError } from "../common/entitlements";
import { AuthService } from "../auth/auth.service";
import {
  AuthApiException,
  type AuthRequest,
  type SessionContext,
} from "../auth/auth.types";
import { SESSION_COOKIE } from "../auth/cookie.util";
import { CurrentAuth } from "../auth/decorators/current-auth.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import { JwtSessionGuard } from "../auth/guards/jwt-session.guard";
import { OriginGuard } from "../auth/guards/origin.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { ServicesService } from "./services.service";

@ApiTags("services")
@Controller("services")
@UseGuards(OriginGuard)
export class ServicesController {
  constructor(
    private readonly servicesService: ServicesService,
    private readonly authService: AuthService
  ) {}

  private handleError(
    res: Response,
    err: unknown,
    fallback: string,
    requestId?: string
  ): void {
    if (err instanceof EntitlementError) {
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof AuthApiException) {
      res.status(err.getStatus()).json(err.getResponse());
      return;
    }
    createApiLogger("api.services", { requestId }).error({ err }, fallback);
    res.status(500).json({ error: fallback });
  }

  @Get()
  @ApiOperation({ summary: "Search and list marketplace or provider services" })
  async list(
    @Query() query: Record<string, string | undefined>,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const ctx = await this.authService.getSessionContextFromToken(
        req.cookies?.[SESSION_COOKIE]
      );
      const result = await this.servicesService.list({
        query,
        viewer: ctx?.user ?? null,
      });
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to load services", req.requestId);
    }
  }

  @Post()
  @UseGuards(JwtSessionGuard, RolesGuard)
  @Roles("PROVIDER", "ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Create a service (Provider/Admin)" })
  async create(
    @CurrentAuth() auth: SessionContext,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const result = await this.servicesService.create(auth.user, body);
      res.status(201).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to create service", req.requestId);
    }
  }

  @Get(":id/availability")
  @ApiOperation({ summary: "Get available booking slots for a service and date" })
  async availability(
    @Param("id") id: string,
    @Query() query: { date?: string; staffId?: string; durationMinutes?: string },
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const result = await this.servicesService.getAvailability(id, query);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Failed to check availability",
        req.requestId
      );
    }
  }

  @Get(":id")
  @ApiOperation({ summary: "Get service details by ID or slug" })
  async detail(
    @Param("id") id: string,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const ctx = await this.authService.getSessionContextFromToken(
        req.cookies?.[SESSION_COOKIE]
      );
      const result = await this.servicesService.getByIdOrSlug(
        id,
        ctx?.user ?? null
      );
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to load service", req.requestId);
    }
  }

  @Patch(":id")
  @UseGuards(JwtSessionGuard)
  @ApiOperation({ summary: "Update or publish a service" })
  async update(
    @CurrentAuth() auth: SessionContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const result = await this.servicesService.update(auth.user, id, body);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to update service", req.requestId);
    }
  }

  @Delete(":id")
  @UseGuards(JwtSessionGuard)
  @ApiOperation({ summary: "Archive (if booked) or delete a service" })
  async remove(
    @CurrentAuth() auth: SessionContext,
    @Param("id") id: string,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const result = await this.servicesService.remove(auth.user, id);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to delete service", req.requestId);
    }
  }
}
