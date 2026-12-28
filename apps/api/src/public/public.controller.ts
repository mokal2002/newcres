import { Controller, Get, HttpException, Param, Req, Res } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import type { AuthRequest } from "../auth/auth.types";
import { createApiLogger } from "../common/logger";
import { PublicService } from "./public.service";

@ApiTags("public")
@Controller("public")
export class PublicController {
  constructor(private readonly publicService: PublicService) {}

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
    createApiLogger("api.public", { requestId }).error({ err }, fallback);
    res.status(500).json({ error: fallback });
  }

  @Get("home")
  @ApiOperation({ summary: "Public home page categories, featured services, and hero copy" })
  async home(@Req() req: AuthRequest, @Res() res: Response) {
    try {
      res.status(200).json(await this.publicService.getHomeData());
    } catch (err) {
      this.handleError(res, err, "Failed to load home data", req.requestId);
    }
  }

  @Get("categories/:slug")
  @ApiOperation({ summary: "Public category details with published services" })
  async categoryBySlug(
    @Param("slug") slug: string,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      res.status(200).json(await this.publicService.getCategoryBySlug(slug));
    } catch (err) {
      this.handleError(res, err, "Failed to load category", req.requestId);
    }
  }

  @Get("providers")
  @ApiOperation({ summary: "List active public providers" })
  async providers(@Req() req: AuthRequest, @Res() res: Response) {
    try {
      res.status(200).json(await this.publicService.listProviders());
    } catch (err) {
      this.handleError(res, err, "Failed to load providers", req.requestId);
    }
  }

  @Get("providers/:id")
  @ApiOperation({ summary: "Public provider profile and published services" })
  async providerById(
    @Param("id") id: string,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      res.status(200).json(await this.publicService.getProviderById(id));
    } catch (err) {
      this.handleError(res, err, "Failed to load provider", req.requestId);
    }
  }

  @Get("blog")
  @ApiOperation({ summary: "List published blog articles" })
  async blogList(@Req() req: AuthRequest, @Res() res: Response) {
    try {
      res.status(200).json(await this.publicService.listBlogPosts());
    } catch (err) {
      this.handleError(res, err, "Failed to load blog posts", req.requestId);
    }
  }

  @Get("blog/:slug")
  @ApiOperation({ summary: "Get published blog article by slug" })
  async blogBySlug(
    @Param("slug") slug: string,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      res.status(200).json(await this.publicService.getBlogPostBySlug(slug));
    } catch (err) {
      this.handleError(res, err, "Failed to load blog post", req.requestId);
    }
  }

  @Get("faqs")
  @ApiOperation({ summary: "List active FAQs" })
  async faqs(@Req() req: AuthRequest, @Res() res: Response) {
    try {
      res.status(200).json(await this.publicService.listFaqs());
    } catch (err) {
      this.handleError(res, err, "Failed to load FAQs", req.requestId);
    }
  }

  @Get("pages/:slug")
  @ApiOperation({ summary: "Get published CMS page by slug" })
  async cmsPageBySlug(
    @Param("slug") slug: string,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      res.status(200).json(await this.publicService.getCmsPageBySlug(slug));
    } catch (err) {
      this.handleError(res, err, "Failed to load page", req.requestId);
    }
  }
}
