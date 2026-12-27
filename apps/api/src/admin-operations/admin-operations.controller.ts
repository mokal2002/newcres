import {
  Body,
  Controller,
  Delete,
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
import { Roles } from "../auth/decorators/roles.decorator";
import { JwtSessionGuard } from "../auth/guards/jwt-session.guard";
import { OriginGuard } from "../auth/guards/origin.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { createApiLogger } from "../common/logger";
import { AdminOperationsService } from "./admin-operations.service";

@ApiTags("admin-operations")
@Controller("admin")
@UseGuards(JwtSessionGuard, RolesGuard)
@Roles("ADMIN", "SUPER_ADMIN")
export class AdminOperationsController {
  constructor(private readonly opsService: AdminOperationsService) {}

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
    createApiLogger("api.admin.operations", { requestId }).error(
      { err },
      fallback
    );
    res.status(500).json({ error: fallback });
  }

  // --- SERVICES ---

  @Get("services")
  @ApiOperation({ summary: "List all services for admin management" })
  async listServices(
    @Query("q") q: string | undefined,
    @Query("status") status: string | undefined,
    @Query("categoryId") categoryId: string | undefined,
    @Query("featured") featured: string | undefined,
    @Query("page") page: string | undefined,
    @Query("pageSize") pageSize: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.opsService.listServices({
        q,
        status,
        categoryId,
        featured,
        page,
        pageSize,
      });
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to fetch services", req.requestId);
    }
  }

  @Post("services")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Create a service as admin" })
  async createService(
    @CurrentAuth() auth: SessionContext,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.opsService.createService(auth.user.id, body);
      res.status(201).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to create service", req.requestId);
    }
  }

  @Get("services/:id")
  @ApiOperation({ summary: "Get single service details for admin" })
  async getService(
    @Param("id") id: string,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.opsService.getService(id);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to load service", req.requestId);
    }
  }

  @Patch("services/:id")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Update a service as admin" })
  async updateService(
    @CurrentAuth() auth: SessionContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.opsService.updateService(
        auth.user.id,
        id,
        body
      );
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to update service", req.requestId);
    }
  }

  @Delete("services/:id")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Delete or archive a service as admin" })
  async deleteService(
    @CurrentAuth() auth: SessionContext,
    @Param("id") id: string,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.opsService.deleteService(auth.user.id, id);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to delete service", req.requestId);
    }
  }

  // --- BOOKINGS ---

  @Get("bookings")
  @ApiOperation({ summary: "List bookings or export CSV as admin" })
  async listBookings(
    @Query("q") q: string | undefined,
    @Query("status") status: string | undefined,
    @Query("paymentStatus") paymentStatus: string | undefined,
    @Query("dateFrom") dateFrom: string | undefined,
    @Query("dateTo") dateTo: string | undefined,
    @Query("export") exportType: string | undefined,
    @Query("page") page: string | undefined,
    @Query("pageSize") pageSize: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.opsService.listBookings({
        q,
        status,
        paymentStatus,
        dateFrom,
        dateTo,
        exportType,
        page,
        pageSize,
      });
      if (result.kind === "csv") {
        res
          .status(200)
          .setHeader("Content-Type", "text/csv; charset=utf-8")
          .setHeader(
            "Content-Disposition",
            `attachment; filename="${result.filename}"`
          )
          .send(result.csv);
        return;
      }
      res.status(200).json(result.body);
    } catch (err) {
      this.handleError(res, err, "Failed to load bookings", req.requestId);
    }
  }

  @Patch("bookings")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Update booking status or staff assignment as admin" })
  async updateBooking(
    @CurrentAuth() auth: SessionContext,
    @Body()
    body:
      | {
          bookingId?: string;
          status?: string;
          cancellationReason?: string;
          staffId?: string | null;
        }
      | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.opsService.updateBooking(auth.user.id, body);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Failed to update booking", req.requestId);
    }
  }

  // --- VERIFICATIONS ---

  @Get("verifications")
  @ApiOperation({ summary: "List provider verification requests" })
  async listVerifications(
    @Query("page") page: string | undefined,
    @Query("pageSize") pageSize: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.opsService.listVerifications({
        page,
        pageSize,
      });
      res.status(200).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Failed to load verification requests",
        req.requestId
      );
    }
  }

  @Patch("verifications")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Approve, reject, or request resubmission of verification" })
  async updateVerification(
    @CurrentAuth() auth: SessionContext,
    @Body()
    body: { id?: string; status?: string; reviewNotes?: string } | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.opsService.updateVerification(
        auth.user.id,
        body
      );
      res.status(200).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Failed to update verification request",
        req.requestId
      );
    }
  }

  // --- MEMBERSHIPS ---

  @Get("memberships")
  @ApiOperation({ summary: "List membership plans, addons, or transactions" })
  async listMemberships(
    @Query("kind") kind: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.opsService.listMemberships(kind);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Failed to load membership data",
        req.requestId
      );
    }
  }

  @Post("memberships")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Create a membership plan, addon, or manual assignment" })
  async createMembership(
    @CurrentAuth() auth: SessionContext,
    @Body() body: Record<string, unknown> | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.opsService.createMembership(auth.user.id, body);
      res.status(201).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Membership operation failed",
        req.requestId
      );
    }
  }

  @Patch("memberships")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Toggle membership plan or addon active status" })
  async updateMembership(
    @CurrentAuth() auth: SessionContext,
    @Body()
    body: { kind?: string; id?: string; isActive?: boolean } | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.opsService.updateMembership(auth.user.id, body);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Update failed", req.requestId);
    }
  }

  // --- MARKETING ---

  @Get("marketing")
  @ApiOperation({ summary: "List coupons, newsletter subscribers, or announcements" })
  async listMarketing(
    @Query("kind") kind: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.opsService.listMarketing(kind);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Failed to load marketing data",
        req.requestId
      );
    }
  }

  @Post("marketing")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Create coupon, announcement, or send newsletter campaign" })
  async createMarketing(
    @CurrentAuth() auth: SessionContext,
    @Body() body: Record<string, unknown> | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.opsService.createMarketing(auth.user.id, body);
      const status = body?.kind === "campaign" ? 200 : 201;
      res.status(status).json(result);
    } catch (err) {
      this.handleError(res, err, "Marketing action failed", req.requestId);
    }
  }

  @Patch("marketing")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Toggle coupon or announcement active status" })
  async updateMarketing(
    @CurrentAuth() auth: SessionContext,
    @Body()
    body: { kind?: string; id?: string; isActive?: boolean } | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.opsService.updateMarketing(auth.user.id, body);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Update failed", req.requestId);
    }
  }

  // --- COMMUNICATION ---

  @Get("communication")
  @ApiOperation({ summary: "List conversations, notifications, contact messages, or templates" })
  async listCommunication(
    @Query("kind") kind: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.opsService.listCommunication(kind);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Failed to load communication data",
        req.requestId
      );
    }
  }

  @Post("communication")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Save email/SMS templates or reply to contact messages" })
  async createCommunication(
    @CurrentAuth() auth: SessionContext,
    @Body() body: Record<string, unknown> | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.opsService.createCommunication(
        auth.user.id,
        body
      );
      const status = body?.kind === "reply-contact" ? 200 : 201;
      res.status(status).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Communication action failed",
        req.requestId
      );
    }
  }

  // --- OUTBOX ---

  @Get("outbox")
  @ApiOperation({ summary: "Inspect NotificationOutbox counts and recent items" })
  async listOutbox(
    @Query("status") status: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.opsService.listOutbox(status);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(
        res,
        err,
        "Failed to inspect notification outbox",
        req.requestId
      );
    }
  }

  @Post("outbox")
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: "Manually retry an outbox item or process a batch" })
  async actOutbox(
    @CurrentAuth() auth: SessionContext,
    @Body() body: { action?: string; id?: string } | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ) {
    try {
      const result = await this.opsService.actOutbox(auth.user.id, body);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(res, err, "Outbox operation failed", req.requestId);
    }
  }
}
