import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { createApiLogger } from "../common/logger";
import {
  AuthApiException,
  type AuthRequest,
  type SessionContext,
} from "./auth.types";
import { AuthService, LoginRateLimitException } from "./auth.service";
import {
  SESSION_COOKIE,
  clearSessionCookieOnResponse,
  setSessionCookieOnResponse,
} from "./cookie.util";
import { CurrentAuth } from "./decorators/current-auth.decorator";
import { JwtSessionGuard } from "./guards/jwt-session.guard";
import { OriginGuard } from "./guards/origin.guard";
import { RateLimitService } from "./rate-limit.service";

@ApiTags("auth")
@Controller("auth")
@UseGuards(OriginGuard)
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly rateLimit: RateLimitService
  ) {}

  private handleControllerError(
    res: Response,
    err: unknown,
    fallbackMessage: string,
    component: string,
    requestId?: string
  ): void {
    if (err instanceof LoginRateLimitException) {
      res.setHeader("Retry-After", String(err.retryAfterSeconds));
      res.status(err.getStatus()).json(err.getResponse());
      return;
    }
    if (err instanceof AuthApiException) {
      res.status(err.getStatus()).json(err.getResponse());
      return;
    }
    createApiLogger(component, { requestId }).error(
      { err },
      fallbackMessage
    );
    res.status(500).json({ error: fallbackMessage });
  }

  @Post("register")
  @ApiOperation({ summary: "Register a new customer or provider account" })
  @ApiResponse({ status: 201, description: "Account registered and session issued" })
  async register(
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const ip = this.rateLimit.getClientIpFromHeaders(req.headers);
      const userAgent =
        typeof req.headers["user-agent"] === "string"
          ? req.headers["user-agent"]
          : null;
      const result = await this.authService.register({
        body,
        ip,
        userAgent,
        requestId: req.requestId,
      });
      setSessionCookieOnResponse(res, result.token);
      res.status(201).json({ user: result.user });
    } catch (err) {
      this.handleControllerError(
        res,
        err,
        "Registration failed",
        "api.auth.register",
        req.requestId
      );
    }
  }

  @Post("login")
  @HttpCode(200)
  @ApiOperation({ summary: "Authenticate user and create server-side session" })
  @ApiResponse({ status: 200, description: "Authenticated" })
  async login(
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const ip = this.rateLimit.getClientIpFromHeaders(req.headers);
      const userAgent =
        typeof req.headers["user-agent"] === "string"
          ? req.headers["user-agent"]
          : null;
      const result = await this.authService.login({
        body,
        ip,
        userAgent,
        requestId: req.requestId,
      });
      if (result.requiresTwoFactor) {
        res.status(200).json({
          requiresTwoFactor: true,
          challengeToken: result.challengeToken,
        });
        return;
      }
      setSessionCookieOnResponse(res, result.token);
      res.status(200).json({
        user: result.user,
        ...(result.requiresTwoFactorEnrollment
          ? { requiresTwoFactorEnrollment: true }
          : {}),
      });
    } catch (err) {
      this.handleControllerError(
        res,
        err,
        "Login failed",
        "api.auth.login",
        req.requestId
      );
    }
  }

  @Post("logout")
  @HttpCode(200)
  @ApiOperation({ summary: "Revoke current session and clear cookie" })
  @ApiResponse({ status: 200, description: "Logged out" })
  async logout(@Req() req: AuthRequest, @Res() res: Response): Promise<void> {
    try {
      const token = req.cookies?.[SESSION_COOKIE];
      const result = await this.authService.logout(token, req.requestId);
      clearSessionCookieOnResponse(res);
      res.status(200).json(result);
    } catch (err) {
      this.handleControllerError(
        res,
        err,
        "Logout failed",
        "api.auth.logout",
        req.requestId
      );
    }
  }

  @Get("me")
  @ApiOperation({ summary: "Get current authenticated user from database" })
  @ApiResponse({ status: 200, description: "Authenticated user" })
  @ApiResponse({ status: 401, description: "Unauthenticated ({ user: null })" })
  async getMe(@Req() req: AuthRequest, @Res() res: Response): Promise<void> {
    try {
      const token = req.cookies?.[SESSION_COOKIE];
      const ctx = await this.authService.getSessionContextFromToken(token);
      if (!ctx) {
        res.status(401).json({ user: null });
        return;
      }
      res.status(200).json({ user: ctx.user });
    } catch (err) {
      createApiLogger("api.auth.me", { requestId: req.requestId }).error(
        { err },
        "Failed to resolve current user"
      );
      res.status(401).json({ user: null });
    }
  }

  @Patch("me")
  @UseGuards(JwtSessionGuard)
  @ApiOperation({ summary: "Update current user profile" })
  @ApiResponse({ status: 200, description: "Profile updated" })
  async updateMe(
    @CurrentAuth() auth: SessionContext,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const result = await this.authService.updateProfile(auth.user, body);
      res.status(200).json(result);
    } catch (err) {
      this.handleControllerError(
        res,
        err,
        "Failed to update profile",
        "api.auth.me",
        req.requestId
      );
    }
  }

  @Post("change-password")
  @HttpCode(200)
  @UseGuards(JwtSessionGuard)
  @ApiOperation({ summary: "Change password and revoke all active sessions" })
  @ApiResponse({ status: 200, description: "Password changed" })
  async changePassword(
    @CurrentAuth() auth: SessionContext,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const result = await this.authService.changePassword(
        auth.user,
        body,
        req.requestId
      );
      clearSessionCookieOnResponse(res);
      res.status(200).json(result);
    } catch (err) {
      this.handleControllerError(
        res,
        err,
        "Failed to change password",
        "api.auth.change-password",
        req.requestId
      );
    }
  }

  @Post("forgot-password")
  @HttpCode(200)
  @ApiOperation({ summary: "Request password reset email" })
  @ApiResponse({ status: 200, description: "Generic password reset response" })
  async forgotPassword(
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const ip = this.rateLimit.getClientIpFromHeaders(req.headers);
      const result = await this.authService.requestPasswordReset({
        body,
        ip,
        requestId: req.requestId,
      });
      res.status(200).json(result);
    } catch (err) {
      this.handleControllerError(
        res,
        err,
        "Request failed",
        "api.auth.forgot-password",
        req.requestId
      );
    }
  }

  @Put("forgot-password")
  @ApiOperation({ summary: "Complete password reset with single-use token" })
  @ApiResponse({ status: 200, description: "Password reset completed" })
  async resetPassword(
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const ip = this.rateLimit.getClientIpFromHeaders(req.headers);
      const result = await this.authService.completePasswordReset({
        body,
        ip,
        requestId: req.requestId,
      });
      res.status(200).json(result);
    } catch (err) {
      this.handleControllerError(
        res,
        err,
        "Reset failed",
        "api.auth.forgot-password",
        req.requestId
      );
    }
  }

  @Get("sessions")
  @UseGuards(JwtSessionGuard)
  @ApiOperation({ summary: "List active sessions for current user" })
  @ApiResponse({ status: 200, description: "Active sessions list" })
  async listSessions(
    @CurrentAuth() auth: SessionContext,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const result = await this.authService.listSessions(auth);
      res.status(200).json(result);
    } catch (err) {
      this.handleControllerError(
        res,
        err,
        "Failed to load sessions",
        "api.auth.sessions",
        req.requestId
      );
    }
  }

  @Delete("sessions")
  @UseGuards(JwtSessionGuard)
  @ApiOperation({ summary: "Revoke one, other, or all sessions" })
  @ApiResponse({ status: 200, description: "Session(s) revoked" })
  async deleteSessions(
    @CurrentAuth() auth: SessionContext,
    @Query("id") sessionId: string | undefined,
    @Query("scope") scope: string | undefined,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const result = await this.authService.deleteSessions({
        ctx: auth,
        sessionId,
        scope,
        requestId: req.requestId,
      });
      if (result.clearCookie) {
        clearSessionCookieOnResponse(res);
      }
      res.status(200).json({
        ok: result.ok,
        ...(result.revokedCount !== undefined
          ? { revokedCount: result.revokedCount }
          : {}),
      });
    } catch (err) {
      this.handleControllerError(
        res,
        err,
        "Failed to revoke session",
        "api.auth.sessions",
        req.requestId
      );
    }
  }

  @Post("2fa/login-verify")
  @HttpCode(200)
  @ApiOperation({ summary: "Verify TOTP or recovery code to complete login" })
  async verifyTotpLogin(
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const ip = this.rateLimit.getClientIpFromHeaders(req.headers);
      const userAgent =
        typeof req.headers["user-agent"] === "string"
          ? req.headers["user-agent"]
          : null;
      const result = await this.authService.verifyTotpChallengeAndLogin({
        body,
        ip,
        userAgent,
        requestId: req.requestId,
      });
      setSessionCookieOnResponse(res, result.token);
      res.status(200).json({ user: result.user });
    } catch (err) {
      this.handleControllerError(
        res,
        err,
        "Two-factor verification failed",
        "api.auth.2fa.login-verify",
        req.requestId
      );
    }
  }

  @Post("2fa/setup")
  @UseGuards(JwtSessionGuard)
  @HttpCode(200)
  @ApiOperation({ summary: "Initiate TOTP enrollment for ADMIN or SUPER_ADMIN" })
  async setupTotp(
    @CurrentAuth() ctx: SessionContext,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const result = await this.authService.setupTotp(ctx, req.requestId);
      res.status(200).json(result);
    } catch (err) {
      this.handleControllerError(
        res,
        err,
        "Failed to initialize TOTP setup",
        "api.auth.2fa.setup",
        req.requestId
      );
    }
  }

  @Post("2fa/verify-setup")
  @UseGuards(JwtSessionGuard)
  @HttpCode(200)
  @ApiOperation({ summary: "Confirm TOTP setup and issue single-use recovery codes" })
  async verifyTotpSetup(
    @CurrentAuth() ctx: SessionContext,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const ip = this.rateLimit.getClientIpFromHeaders(req.headers);
      const result = await this.authService.verifyTotpSetup(
        ctx,
        body,
        ip,
        req.requestId
      );
      res.status(200).json(result);
    } catch (err) {
      this.handleControllerError(
        res,
        err,
        "Failed to verify TOTP setup",
        "api.auth.2fa.verify-setup",
        req.requestId
      );
    }
  }

  @Post("2fa/disable")
  @UseGuards(JwtSessionGuard)
  @HttpCode(200)
  @ApiOperation({ summary: "Disable TOTP and revoke other active sessions" })
  async disableTotp(
    @CurrentAuth() ctx: SessionContext,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const ip = this.rateLimit.getClientIpFromHeaders(req.headers);
      const result = await this.authService.disableTotp(
        ctx,
        body,
        ip,
        req.requestId
      );
      res.status(200).json(result);
    } catch (err) {
      this.handleControllerError(
        res,
        err,
        "Failed to disable TOTP",
        "api.auth.2fa.disable",
        req.requestId
      );
    }
  }

  @Post("2fa/step-up")
  @UseGuards(JwtSessionGuard)
  @HttpCode(200)
  @ApiOperation({ summary: "Refresh two-factor verification for sensitive operations" })
  async stepUpTotp(
    @CurrentAuth() ctx: SessionContext,
    @Body() body: unknown,
    @Req() req: AuthRequest,
    @Res() res: Response
  ): Promise<void> {
    try {
      const ip = this.rateLimit.getClientIpFromHeaders(req.headers);
      const result = await this.authService.stepUpTotp(
        ctx,
        body,
        ip,
        req.requestId
      );
      res.status(200).json(result);
    } catch (err) {
      this.handleControllerError(
        res,
        err,
        "Two-factor step-up verification failed",
        "api.auth.2fa.step-up",
        req.requestId
      );
    }
  }
}
