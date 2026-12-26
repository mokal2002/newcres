import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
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
import { AddressesService } from "./addresses.service";

@ApiTags("addresses")
@Controller("addresses")
@UseGuards(OriginGuard, JwtSessionGuard)
export class AddressesController {
  constructor(private readonly addressesService: AddressesService) {}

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
    createApiLogger("api.addresses", { requestId }).error({ err }, fallback);
    res.status(500).json({ error: fallback });
  }

  @Get()
  @ApiOperation({ summary: "List customer saved addresses" })
  async list(
    @CurrentAuth() auth: SessionContext,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const result = await this.addressesService.list(auth.user.id);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to fetch saved addresses", req.requestId);
    }
  }

  @Post()
  @ApiOperation({ summary: "Create a saved customer address" })
  async create(
    @CurrentAuth() auth: SessionContext,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const result = await this.addressesService.create(auth.user.id, body);
      res.status(201).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to save address", req.requestId);
    }
  }

  @Patch(":id")
  @ApiOperation({ summary: "Update a saved customer address" })
  async update(
    @CurrentAuth() auth: SessionContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const result = await this.addressesService.update(auth.user.id, id, body);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to update address", req.requestId);
    }
  }

  @Delete(":id")
  @ApiOperation({ summary: "Delete a saved customer address" })
  async remove(
    @CurrentAuth() auth: SessionContext,
    @Param("id") id: string,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const result = await this.addressesService.remove(auth.user.id, id);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to delete address", req.requestId);
    }
  }
}
