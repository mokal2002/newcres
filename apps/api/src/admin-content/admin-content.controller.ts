import {
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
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
import { Roles } from "../auth/decorators/roles.decorator";
import { JwtSessionGuard } from "../auth/guards/jwt-session.guard";
import { OriginGuard } from "../auth/guards/origin.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { createApiLogger } from "../common/logger";
import { AdminContentService } from "./admin-content.service";

@ApiTags("admin-content")
@Controller("admin")
@UseGuards(JwtSessionGuard, RolesGuard)
@Roles("ADMIN", "SUPER_ADMIN")
export class AdminContentController {
  constructor(private readonly contentService: AdminContentService) {}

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
    createApiLogger("api.admin.content", { requestId }).error(
      { err },
      fallback
    );
    res.status(500).json({ error: fallback });
  }

  // --- REVIEWS ---

  @Get("reviews")
  @ApiOperation({ summary: "List reviews or review types for moderation" })
  async listReviews(
    @Query("kind") kind: string | undefined,
    @Query("page") page: string | undefined,
    @Query("pageSize") pageSize: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.contentService.listReviews({
        kind,
        page,
        pageSize,
      });
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to load reviews", req.requestId);
    }
  }

  @Post("reviews")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Create a review type" })
  async createReviewType(
    @CurrentAuth() auth: SessionContext,
    @Body() body: { name?: string; sortOrder?: number } | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.contentService.createReviewType(
        auth.user.id,
        body
      );
      res.status(201).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Failed to create review type",
        req.requestId
      );
    }
  }

  @Patch("reviews")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Moderate a review or toggle a review type" })
  async updateReview(
    @CurrentAuth() auth: SessionContext,
    @Body()
    body:
      | { kind?: string; id?: string; isActive?: boolean; status?: string }
      | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.contentService.updateReview(auth.user.id, body);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to moderate review", req.requestId);
    }
  }

  @Delete("reviews")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Delete a review or review type" })
  async deleteReview(
    @CurrentAuth() auth: SessionContext,
    @Query("id") id: string | undefined,
    @Query("kind") kind: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.contentService.deleteReview(
        auth.user.id,
        id,
        kind
      );
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Delete failed", req.requestId);
    }
  }

  // --- CATEGORIES ---

  @Get("categories")
  @ApiOperation({ summary: "List all categories with counts" })
  async listCategories(@Req() req: AuthRequest, @Res() res: Response) {
    try {
      const result = await this.contentService.listCategories();
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to load categories", req.requestId);
    }
  }

  @Post("categories")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Create a category" })
  async createCategory(
    @CurrentAuth() auth: SessionContext,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.contentService.createCategory(
        auth.user.id,
        body
      );
      res.status(201).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to create category", req.requestId);
    }
  }

  @Patch("categories")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Update a category" })
  async updateCategory(
    @CurrentAuth() auth: SessionContext,
    @Body() body: Record<string, unknown> | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.contentService.updateCategory(
        auth.user.id,
        body
      );
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to update category", req.requestId);
    }
  }

  @Delete("categories")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Delete an unused category" })
  async deleteCategory(
    @CurrentAuth() auth: SessionContext,
    @Query("id") id: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.contentService.deleteCategory(auth.user.id, id);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to delete category", req.requestId);
    }
  }

  // --- LOCATIONS ---

  @Get("locations")
  @ApiOperation({ summary: "List countries, states, or cities" })
  async listLocations(
    @Query("kind") kind: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.contentService.listLocations(kind);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to load locations", req.requestId);
    }
  }

  @Post("locations")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Create a country, state, or city" })
  async createLocation(
    @CurrentAuth() auth: SessionContext,
    @Body()
    body:
      | {
          kind?: string;
          name?: string;
          code?: string;
          dialCode?: string;
          countryId?: string;
          stateId?: string;
        }
      | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.contentService.createLocation(
        auth.user.id,
        body
      );
      res.status(201).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to create location", req.requestId);
    }
  }

  @Patch("locations")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Toggle location active status" })
  async updateLocation(
    @Body()
    body: { kind?: string; id?: string; isActive?: boolean } | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.contentService.updateLocation(body);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Update failed", req.requestId);
    }
  }

  // --- CMS ---

  @Get("cms")
  @ApiOperation({ summary: "List CMS pages, blogs, FAQs, or testimonials" })
  async listCms(
    @Query("kind") kind: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.contentService.listCms(kind);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to load CMS data", req.requestId);
    }
  }

  @Post("cms")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Create a CMS entity with HTML sanitization" })
  async createCms(
    @CurrentAuth() auth: SessionContext,
    @Body() body: Record<string, unknown> | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.contentService.createCms(auth.user.id, body);
      res.status(201).json(result);
    } catch (err) {
      this.handleError(res, err, "CMS create failed", req.requestId);
    }
  }

  @Patch("cms")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Update a CMS entity" })
  async updateCms(
    @CurrentAuth() auth: SessionContext,
    @Body() body: Record<string, unknown> | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.contentService.updateCms(auth.user.id, body);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "CMS update failed", req.requestId);
    }
  }

  @Delete("cms")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Delete a CMS entity" })
  async deleteCms(
    @Query("kind") kind: string | undefined,
    @Query("id") id: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.contentService.deleteCms(kind, id);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "CMS delete failed", req.requestId);
    }
  }

  // --- OFFERS ---

  @Get("offers")
  @ApiOperation({ summary: "List all service offers for admin oversight" })
  async listOffers(@Req() req: AuthRequest, @Res() res: Response) {
    try {
      const result = await this.contentService.listOffers();
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to fetch offers", req.requestId);
    }
  }

  @Patch("offers")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Update service offer status" })
  async updateOffer(
    @CurrentAuth() auth: SessionContext,
    @Body() body: { id?: string; status?: string } | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.contentService.updateOffer(auth.user.id, body);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to update offer", req.requestId);
    }
  }
}
