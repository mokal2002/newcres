import {
  Body,
  Controller,
  Get,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { createApiLogger } from "../common/logger";
import { AuthApiException, type AuthRequest } from "../auth/auth.types";
import { Roles } from "../auth/decorators/roles.decorator";
import { JwtSessionGuard } from "../auth/guards/jwt-session.guard";
import { OriginGuard } from "../auth/guards/origin.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { CategoriesService } from "./categories.service";

@ApiTags("categories")
@Controller("categories")
@UseGuards(OriginGuard)
export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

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
    createApiLogger("api.categories", { requestId }).error({ err }, fallback);
    res.status(500).json({ error: fallback });
  }

  @Get()
  @ApiOperation({ summary: "List active categories with published service counts" })
  async list(@Req() req: AuthRequest, @Res() res: Response): Promise<void> {
    try {
      const result = await this.categoriesService.list();
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to fetch categories", req.requestId);
    }
  }

  @Post()
  @UseGuards(JwtSessionGuard, RolesGuard)
  @Roles("ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Create a category (Admin/Super Admin)" })
  async create(
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const result = await this.categoriesService.create(body);
      res.status(201).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to create category", req.requestId);
    }
  }

  @Patch()
  @UseGuards(JwtSessionGuard, RolesGuard)
  @Roles("ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Update a category (Admin/Super Admin)" })
  async update(
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const result = await this.categoriesService.update(body);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to update category", req.requestId);
    }
  }
}
