import { Inject, Injectable, Optional } from "@nestjs/common";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify, type JWTPayload } from "jose";
import { z } from "zod";
import { prisma as defaultPrisma, type PrismaClient } from "@crescent/db";
import {
  ChangePasswordSchema,
  ForgotPasswordRequestSchema,
  LoginSchema,
  ProfileUpdateSchema,
  RegisterSchema,
  ResetPasswordSchema,
  normalizePinCodes,
} from "@crescent/shared";
import { loadApiEnv } from "../config/env";
import { createApiLogger } from "../common/logger";
import { MailService } from "../mail/mail.service";
import { RateLimitService } from "./rate-limit.service";
import { SESSION_TTL_SECONDS } from "./cookie.util";
import {
  AuthApiException,
  type SessionContext,
  type SessionUser,
  type UserRoleType,
} from "./auth.types";
import {
  decryptTotpSecret,
  encryptTotpSecret,
  generateRecoveryCodes,
  generateTotpProvisioning,
  hashRecoveryCode,
  verifyTotpCode,
} from "./totp.util";

const TotpChallengeVerifySchema = z.object({
  challengeToken: z.string().min(1),
  code: z.string().optional(),
  recoveryCode: z.string().optional(),
});

const TotpCodeSchema = z.object({
  code: z.string().min(6).max(12),
});

const TotpDisableSchema = z.object({
  password: z.string().min(1),
  code: z.string().optional(),
  recoveryCode: z.string().optional(),
});

const TotpStepUpSchema = z.object({
  code: z.string().optional(),
  recoveryCode: z.string().optional(),
});

export const PRISMA_CLIENT = Symbol("PRISMA_CLIENT");
const LAST_SEEN_THROTTLE_MS = 60_000;

export interface SessionJwtPayload extends JWTPayload {
  sub: string;
  sid: string;
  email: string;
  role: UserRoleType;
  name: string;
}

@Injectable()
export class AuthService {
  private readonly prisma: PrismaClient;

  constructor(
    private readonly rateLimit: RateLimitService,
    private readonly mail: MailService,
    @Optional() @Inject(PRISMA_CLIENT) prismaClient?: PrismaClient
  ) {
    this.prisma = prismaClient ?? defaultPrisma;
  }

  private getJwtSecretBytes(): Uint8Array {
    return new TextEncoder().encode(loadApiEnv().authSecret);
  }

  async hashPassword(password: string): Promise<string> {
    return bcrypt.hash(password, 12);
  }

  async verifyPassword(password: string, hash: string): Promise<boolean> {
    return bcrypt.compare(password, hash);
  }

  maskIpAddress(ip: string | null | undefined): string | null {
    if (!ip) return null;
    const trimmed = ip.trim();
    if (!trimmed) return null;
    if (trimmed.includes(".")) {
      const parts = trimmed.split(".");
      if (parts.length === 4) {
        return `${parts[0]}.${parts[1]}.${parts[2]}.0`;
      }
    }
    if (trimmed.includes(":")) {
      const hextets = trimmed.split(":");
      return `${hextets.slice(0, 3).join(":")}::`;
    }
    return null;
  }

  async createSessionToken(payload: {
    sub: string;
    sid: string;
    email: string;
    role: UserRoleType;
    name: string;
  }): Promise<string> {
    return new SignJWT({
      email: payload.email,
      role: payload.role,
      name: payload.name,
      sid: payload.sid,
    })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(payload.sub)
      .setJti(payload.sid)
      .setIssuedAt()
      .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
      .sign(this.getJwtSecretBytes());
  }

  async verifySessionToken(token: string): Promise<SessionJwtPayload | null> {
    try {
      const { payload } = await jwtVerify(token, this.getJwtSecretBytes());
      if (
        payload.purpose === "totp_challenge" ||
        typeof payload.sub !== "string" ||
        typeof payload.sid !== "string" ||
        !payload.sub ||
        !payload.sid
      ) {
        return null;
      }
      return payload as SessionJwtPayload;
    } catch {
      return null;
    }
  }

  private async createTotpChallengeToken(user: {
    id: string;
    role: string;
  }): Promise<string> {
    return new SignJWT({
      purpose: "totp_challenge",
      role: user.role,
    })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(user.id)
      .setJti(crypto.randomUUID())
      .setIssuedAt()
      .setExpirationTime("300s")
      .sign(this.getJwtSecretBytes());
  }

  private async verifyTotpChallengeToken(
    token: string
  ): Promise<{ sub: string; role: string } | null> {
    try {
      const { payload } = await jwtVerify(token, this.getJwtSecretBytes());
      if (
        payload.purpose !== "totp_challenge" ||
        typeof payload.sub !== "string" ||
        typeof payload.role !== "string"
      ) {
        return null;
      }
      return { sub: payload.sub, role: payload.role };
    } catch {
      return null;
    }
  }

  async createServerSession(
    userId: string,
    meta?: {
      userAgent?: string | null;
      ipAddress?: string | null;
      twoFactorVerifiedAt?: Date | null;
    }
  ): Promise<{ id: string; expiresAt: Date }> {
    const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
    return this.prisma.session.create({
      data: {
        userId,
        expiresAt,
        twoFactorVerifiedAt: meta?.twoFactorVerifiedAt ?? null,
        userAgent: meta?.userAgent ? meta.userAgent.slice(0, 255) : null,
        ipAddress: this.maskIpAddress(meta?.ipAddress),
      },
      select: { id: true, expiresAt: true },
    });
  }

  async revokeSessionById(sessionId: string, reason: string): Promise<boolean> {
    const result = await this.prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    return result.count > 0;
  }

  async revokeAllUserSessions(
    userId: string,
    reason: string,
    exceptSessionId?: string
  ): Promise<number> {
    const result = await this.prisma.session.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    return result.count;
  }

  async getSessionContextFromToken(
    token: string | undefined | null
  ): Promise<SessionContext | null> {
    if (!token) return null;
    const payload = await this.verifySessionToken(token);
    if (!payload) return null;

    const now = new Date();
    const session = await this.prisma.session.findUnique({
      where: { id: payload.sid },
      select: {
        id: true,
        userId: true,
        expiresAt: true,
        revokedAt: true,
        twoFactorVerifiedAt: true,
        lastSeenAt: true,
        user: {
          select: {
            id: true,
            email: true,
            name: true,
            firstName: true,
            lastName: true,
            role: true,
            avatarUrl: true,
            isVerifiedProvider: true,
            isActive: true,
            employerId: true,
            totpEnabled: true,
          },
        },
      },
    });

    if (
      !session ||
      session.userId !== payload.sub ||
      session.revokedAt !== null ||
      session.expiresAt <= now ||
      !session.user ||
      !session.user.isActive
    ) {
      return null;
    }

    if (now.getTime() - session.lastSeenAt.getTime() > LAST_SEEN_THROTTLE_MS) {
      void this.prisma.session
        .updateMany({
          where: { id: session.id, revokedAt: null },
          data: { lastSeenAt: now },
        })
        .catch(() => {});
    }

    return {
      user: session.user as SessionUser,
      sessionId: session.id,
      twoFactorVerifiedAt: session.twoFactorVerifiedAt,
    };
  }

  private assertProdClientIp(ip: string | null): void {
    if (process.env.NODE_ENV === "production" && !ip) {
      throw new AuthApiException("Client IP could not be verified.", 403);
    }
  }

  private hashResetToken(rawToken: string): string {
    return crypto.createHash("sha256").update(rawToken).digest("hex");
  }

  async register(params: {
    body: unknown;
    ip: string | null;
    userAgent: string | null;
    requestId?: string;
  }): Promise<{
    user: { id: string; email: string; name: string; role: UserRoleType };
    token: string;
  }> {
    this.assertProdClientIp(params.ip);
    if (params.ip) {
      const rl = this.rateLimit.checkRateLimit(
        `register:ip:${params.ip}`,
        10,
        60_000
      );
      if (!rl.allowed) {
        throw new AuthApiException(
          "Too many registration attempts. Please try again shortly.",
          429
        );
      }
    }

    const parsed = RegisterSchema.safeParse(params.body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid input",
        400
      );
    }

    const { email, password, firstName, lastName, phone, role, businessName } =
      parsed.data;
    const normalizedEmail = email.toLowerCase().trim();

    if (!params.ip) {
      const emailRl = this.rateLimit.checkRateLimit(
        `register:email:${this.rateLimit.hashIdentifier(normalizedEmail)}`,
        5,
        15 * 60_000
      );
      if (!emailRl.allowed) {
        throw new AuthApiException(
          "Too many registration attempts. Please try again shortly.",
          429
        );
      }
    }

    const existing = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });
    if (existing) {
      throw new AuthApiException(
        "An account with this email already exists.",
        409
      );
    }

    const passwordHash = await this.hashPassword(password);
    const verificationToken = crypto.randomBytes(24).toString("hex");
    const fullName = `${firstName.trim()} ${lastName.trim()}`.trim();

    const user = await this.prisma.user.create({
      data: {
        email: normalizedEmail,
        passwordHash,
        name: fullName,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: phone?.trim() || null,
        role,
        businessName:
          role === "PROVIDER" ? businessName?.trim() || fullName : null,
        verificationToken,
        emailVerified: new Date(),
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
      },
    });

    const session = await this.createServerSession(user.id, {
      userAgent: params.userAgent,
      ipAddress: params.ip,
    });
    const token = await this.createSessionToken({
      sub: user.id,
      sid: session.id,
      email: user.email,
      role: user.role as UserRoleType,
      name: user.name,
    });

    const log = createApiLogger("auth.register", { requestId: params.requestId });
    log.info(
      { event: "user_registered", userId: user.id, role: user.role },
      "New account registered"
    );

    const env = loadApiEnv();
    void this.mail
      .sendEmail({
        to: user.email,
        subject: "Welcome to Crescent — Verify Your Account",
        title: `Welcome to Crescent, ${user.name}!`,
        bodyHtml: `<p>Your ${role.toLowerCase()} account is ready. You can verify and manage your profile in your dashboard.</p>`,
        cta: { label: "Open Dashboard", url: `${env.appUrl}/dashboard` },
      })
      .catch(() => {});

    return {
      user: user as { id: string; email: string; name: string; role: UserRoleType },
      token,
    };
  }

  async login(params: {
    body: unknown;
    ip: string | null;
    userAgent: string | null;
    requestId?: string;
  }): Promise<
    | {
        requiresTwoFactor: true;
        challengeToken: string;
      }
    | {
        requiresTwoFactor: false;
        user: { id: string; email: string; name: string; role: UserRoleType };
        token: string;
        requiresTwoFactorEnrollment?: boolean;
        retryAfterSeconds?: number;
      }
  > {
    const log = createApiLogger("auth.login", { requestId: params.requestId });
    this.assertProdClientIp(params.ip);

    if (params.ip) {
      const reqIpLimit = this.rateLimit.checkRateLimit(
        `login:req-ip:${params.ip}`,
        100,
        60_000
      );
      if (!reqIpLimit.allowed) {
        log.warn(
          { event: "login_failed", reason: "ip_request_rate_limited" },
          "Login IP request rate limit exceeded"
        );
        const retryAfter = Math.max(
          1,
          Math.ceil((reqIpLimit.resetAt - Date.now()) / 1000)
        );
        throw new LoginRateLimitException(
          "Too many login attempts. Please wait a minute.",
          retryAfter
        );
      }
    }

    const parsed = LoginSchema.safeParse(params.body);
    if (!parsed.success) {
      log.warn(
        { event: "login_failed", reason: "invalid_payload" },
        "Invalid login payload"
      );
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid credentials",
        400
      );
    }

    const email = parsed.data.email.toLowerCase().trim();
    const reservation = this.rateLimit.reserveLoginAttempt({
      email,
      ip: params.ip,
    });
    if (!reservation.allowed) {
      log.warn(
        { event: "login_failed", reason: "rate_limited" },
        "Login rate limit exceeded"
      );
      throw new LoginRateLimitException(
        "Too many login attempts. Please wait before trying again.",
        reservation.retryAfterSeconds
      );
    }

    try {
      const user = await this.prisma.user.findUnique({
        where: { email },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          passwordHash: true,
          isActive: true,
          totpEnabled: true,
        },
      });

      if (
        !user ||
        !(await this.verifyPassword(parsed.data.password, user.passwordHash))
      ) {
        reservation.recordFailure();
        if (reservation.delayMs > 0) {
          await new Promise((resolve) =>
            setTimeout(resolve, reservation.delayMs)
          );
        }
        log.warn(
          { event: "login_failed", reason: "invalid_credentials" },
          "Authentication failed"
        );
        throw new AuthApiException("Invalid email or password.", 401);
      }

      if (!user.isActive) {
        reservation.recordFailure();
        log.warn(
          {
            event: "login_failed",
            reason: "account_suspended",
            userId: user.id,
          },
          "Suspended account login attempt"
        );
        throw new AuthApiException(
          "Your account has been suspended. Please contact support.",
          403
        );
      }

      const isPrivileged = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
      if (isPrivileged && user.totpEnabled) {
        const challengeToken = await this.createTotpChallengeToken({
          id: user.id,
          role: user.role,
        });
        reservation.commitSuccess();
        log.info(
          { event: "login_totp_challenge", userId: user.id, role: user.role },
          "TOTP challenge issued for privileged account"
        );
        return {
          requiresTwoFactor: true,
          challengeToken,
        };
      }

      const session = await this.createServerSession(user.id, {
        userAgent: params.userAgent,
        ipAddress: params.ip,
      });
      const token = await this.createSessionToken({
        sub: user.id,
        sid: session.id,
        email: user.email,
        role: user.role as UserRoleType,
        name: user.name,
      });

      reservation.commitSuccess();
      log.info(
        {
          event: "login_success",
          userId: user.id,
          role: user.role,
          sessionId: session.id,
        },
        "User authenticated"
      );

      const requiresTwoFactorEnrollment =
        isPrivileged &&
        !user.totpEnabled &&
        loadApiEnv().totpEnforcementMode === "required";

      return {
        requiresTwoFactor: false,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role as UserRoleType,
        },
        token,
        ...(requiresTwoFactorEnrollment ? { requiresTwoFactorEnrollment: true } : {}),
      };
    } catch (err) {
      if (!(err instanceof AuthApiException)) {
        reservation.release();
      }
      throw err;
    }
  }

  async logout(
    token: string | undefined,
    requestId?: string
  ): Promise<{ ok: true }> {
    const ctx = await this.getSessionContextFromToken(token);
    if (ctx) {
      await this.revokeSessionById(ctx.sessionId, "USER_LOGOUT");
      createApiLogger("auth.logout", { requestId }).info(
        {
          event: "logout",
          userId: ctx.user.id,
          sessionId: ctx.sessionId,
        },
        "User session revoked on logout"
      );
    }
    return { ok: true };
  }

  async updateProfile(user: SessionUser, body: unknown) {
    const parsed = ProfileUpdateSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid profile data",
        400
      );
    }

    const data = parsed.data;
    let validatedPinCodes: string[] | undefined = undefined;
    if (data.servicePinCodes !== undefined) {
      const { valid, invalid } = normalizePinCodes(data.servicePinCodes);
      if (invalid.length > 0) {
        throw new AuthApiException(
          `Invalid Indian PIN code(s): ${invalid.join(", ")}. Must be 6 digits starting with 1-9.`,
          400
        );
      }
      validatedPinCodes = valid;
    }

    const firstName = data.firstName ?? user.firstName ?? "";
    const lastName = data.lastName ?? user.lastName ?? "";
    const name = `${firstName} ${lastName}`.trim() || user.name;

    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: {
        ...data,
        ...(validatedPinCodes !== undefined
          ? { servicePinCodes: validatedPinCodes }
          : {}),
        name,
      },
      select: {
        id: true,
        email: true,
        name: true,
        firstName: true,
        lastName: true,
        phone: true,
        avatarUrl: true,
        role: true,
        bio: true,
        address: true,
        city: true,
        country: true,
        businessName: true,
        isVerifiedProvider: true,
        payoutMethod: true,
        servicePinCodes: true,
      },
    });

    return { user: updated };
  }

  async changePassword(
    sessionUser: SessionUser,
    body: unknown,
    requestId?: string
  ): Promise<{ ok: true }> {
    const log = createApiLogger("auth.change-password", { requestId });
    const parsed = ChangePasswordSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException(
        parsed.error.issues[0]?.message || "Invalid password input",
        400
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { id: sessionUser.id },
      select: { id: true, passwordHash: true },
    });
    if (!user) {
      throw new AuthApiException("User not found", 404);
    }

    const valid = await this.verifyPassword(
      parsed.data.currentPassword,
      user.passwordHash
    );
    if (!valid) {
      log.warn(
        { event: "password_change_failed", userId: user.id },
        "Incorrect current password"
      );
      throw new AuthApiException("Current password is incorrect", 400);
    }

    const newHash = await this.hashPassword(parsed.data.newPassword);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: newHash },
    });

    const revoked = await this.revokeAllUserSessions(
      user.id,
      "PASSWORD_CHANGED"
    );
    log.info(
      { event: "password_changed", userId: user.id, revokedSessions: revoked },
      "Password changed and all sessions revoked"
    );

    return { ok: true };
  }

  async requestPasswordReset(params: {
    body: unknown;
    ip: string | null;
    requestId?: string;
  }): Promise<{ message: string }> {
    const log = createApiLogger("auth.forgot-password", {
      requestId: params.requestId,
    });
    this.assertProdClientIp(params.ip);

    if (params.ip) {
      const ipLimit = this.rateLimit.checkRateLimit(
        `forgot:ip:${params.ip}`,
        5,
        60_000
      );
      if (!ipLimit.allowed) {
        throw new AuthApiException("Too many requests", 429);
      }
    }

    const parsed = ForgotPasswordRequestSchema.safeParse(params.body);
    if (!parsed.success) {
      throw new AuthApiException("Valid email is required", 400);
    }

    const genericMessage =
      "If an account exists for that email, a password reset link has been sent.";
    const email = parsed.data.email.toLowerCase().trim();
    const emailLimit = this.rateLimit.checkRateLimit(
      `forgot:email:${this.rateLimit.hashIdentifier(email)}`,
      3,
      15 * 60_000
    );
    if (!emailLimit.allowed) {
      return { message: genericMessage };
    }

    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, isActive: true },
    });

    if (user && user.isActive) {
      const env = loadApiEnv();
      const rawToken = crypto.randomBytes(32).toString("hex");
      const tokenHash = this.hashResetToken(rawToken);
      const resetTokenExpiry = new Date(Date.now() + env.resetTokenTtlMs);
      await this.prisma.user.update({
        where: { id: user.id },
        data: { resetToken: tokenHash, resetTokenExpiry },
      });
      const resetUrl = `${env.appUrl}/reset-password?token=${rawToken}`;
      void this.mail
        .sendEmail({
          to: email,
          subject: "Reset your Crescent password",
          title: "Password Reset Request",
          bodyHtml: `<p>Click the button below to reset your Crescent account password. This link expires shortly and can only be used once.</p>`,
          cta: { label: "Reset Password", url: resetUrl },
        })
        .catch(() => {});
      log.info(
        { event: "password_reset_requested", userId: user.id },
        "Password reset token issued"
      );
    }

    return { message: genericMessage };
  }

  async completePasswordReset(params: {
    body: unknown;
    ip: string | null;
    requestId?: string;
  }): Promise<{ message: string }> {
    const log = createApiLogger("auth.forgot-password", {
      requestId: params.requestId,
    });
    this.assertProdClientIp(params.ip);

    if (params.ip) {
      const rl = this.rateLimit.checkRateLimit(
        `reset:ip:${params.ip}`,
        10,
        60_000
      );
      if (!rl.allowed) {
        throw new AuthApiException(
          "Too many password reset attempts. Please wait a minute.",
          429
        );
      }
    }

    const parsed = ResetPasswordSchema.safeParse(params.body);
    if (!parsed.success) {
      throw new AuthApiException("Invalid token or password", 400);
    }

    const now = new Date();
    const tokenHash = this.hashResetToken(parsed.data.token.trim());
    if (!params.ip) {
      const tokLimit = this.rateLimit.checkRateLimit(
        `reset:tok:${tokenHash.slice(0, 32)}`,
        5,
        15 * 60_000
      );
      if (!tokLimit.allowed) {
        throw new AuthApiException(
          "Too many password reset attempts. Please wait a minute.",
          429
        );
      }
    }

    const user = await this.prisma.user.findFirst({
      where: {
        resetToken: tokenHash,
        resetTokenExpiry: { gt: now },
        isActive: true,
      },
      select: { id: true },
    });

    if (!user) {
      throw new AuthApiException(
        "Reset link is invalid or has expired.",
        400
      );
    }

    const passwordHash = await this.hashPassword(parsed.data.password);
    const consumed = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.updateMany({
        where: {
          id: user.id,
          resetToken: tokenHash,
          resetTokenExpiry: { gt: now },
        },
        data: {
          passwordHash,
          resetToken: null,
          resetTokenExpiry: null,
        },
      });
      return updated.count;
    });

    if (consumed !== 1) {
      throw new AuthApiException(
        "Reset link has already been used or expired.",
        400
      );
    }

    const revoked = await this.revokeAllUserSessions(user.id, "PASSWORD_RESET");
    log.info(
      { event: "password_reset", userId: user.id, revokedSessions: revoked },
      "Password reset completed and sessions revoked"
    );

    return { message: "Password updated successfully." };
  }

  async listSessions(ctx: SessionContext) {
    const sessions = await this.prisma.session.findMany({
      where: {
        userId: ctx.user.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { lastSeenAt: "desc" },
      select: {
        id: true,
        userAgent: true,
        ipAddress: true,
        createdAt: true,
        lastSeenAt: true,
        expiresAt: true,
      },
    });

    return {
      currentSessionId: ctx.sessionId,
      sessions: sessions.map((s) => ({
        ...s,
        isCurrent: s.id === ctx.sessionId,
      })),
    };
  }

  async deleteSessions(params: {
    ctx: SessionContext;
    sessionId?: string;
    scope?: string;
    requestId?: string;
  }): Promise<{ ok: true; revokedCount?: number; clearCookie: boolean }> {
    const log = createApiLogger("auth.sessions", {
      requestId: params.requestId,
    });

    if (params.scope === "others") {
      const revokedCount = await this.revokeAllUserSessions(
        params.ctx.user.id,
        "USER_REVOKED_OTHER_SESSIONS",
        params.ctx.sessionId
      );
      log.info(
        {
          event: "session_revoked",
          userId: params.ctx.user.id,
          scope: "others",
          revokedCount,
        },
        "Other user sessions revoked"
      );
      return { ok: true, revokedCount, clearCookie: false };
    }

    if (params.scope === "all") {
      const revokedCount = await this.revokeAllUserSessions(
        params.ctx.user.id,
        "USER_REVOKED_ALL_SESSIONS"
      );
      log.info(
        {
          event: "session_revoked",
          userId: params.ctx.user.id,
          scope: "all",
          revokedCount,
        },
        "All user sessions revoked"
      );
      return { ok: true, revokedCount, clearCookie: true };
    }

    if (!params.sessionId) {
      throw new AuthApiException("Session id or scope is required", 400);
    }

    const target = await this.prisma.session.findUnique({
      where: { id: params.sessionId },
      select: { id: true, userId: true, revokedAt: true },
    });

    if (!target || target.userId !== params.ctx.user.id) {
      throw new AuthApiException("Session not found", 404);
    }

    await this.revokeSessionById(target.id, "USER_REVOKED_SESSION");
    log.info(
      {
        event: "session_revoked",
        userId: params.ctx.user.id,
        sessionId: target.id,
      },
      "Individual session revoked"
    );

    return {
      ok: true,
      clearCookie: target.id === params.ctx.sessionId,
    };
  }

  private async verifySecondFactorForUser(params: {
    userId: string;
    totpSecretEncrypted: string | null;
    totpLastUsedStep: number | null;
    code?: string;
    recoveryCode?: string;
  }): Promise<{ method: "totp"; matchedStep: number } | { method: "recovery" } | null> {
    if (params.code && params.totpSecretEncrypted) {
      const secretBase32 = decryptTotpSecret(
        params.totpSecretEncrypted,
        loadApiEnv().totpEncryptionKey
      );
      const check = verifyTotpCode({
        secretBase32,
        code: params.code,
        lastUsedStep: params.totpLastUsedStep,
      });
      if (!check.valid) return null;

      const updated = await this.prisma.user.updateMany({
        where: {
          id: params.userId,
          OR: [
            { totpLastUsedStep: null },
            { totpLastUsedStep: { lt: check.matchedStep } },
          ],
        },
        data: { totpLastUsedStep: check.matchedStep },
      });
      if (updated.count === 0) return null;
      return { method: "totp", matchedStep: check.matchedStep };
    }

    if (params.recoveryCode) {
      const codeHash = hashRecoveryCode(params.userId, params.recoveryCode);
      const consumed = await this.prisma.userRecoveryCode.updateMany({
        where: {
          userId: params.userId,
          codeHash,
          usedAt: null,
        },
        data: { usedAt: new Date() },
      });
      if (consumed.count === 1) {
        return { method: "recovery" };
      }
      return null;
    }

    return null;
  }

  private reserveTotpOrThrow(userId: string, ip: string | null) {
    const reservation = this.rateLimit.reserveTotpAttempt({ userId, ip });
    if (!reservation.allowed) {
      throw new LoginRateLimitException(
        "Too many two-factor attempts. Please wait before trying again.",
        reservation.retryAfterSeconds
      );
    }
    return reservation;
  }

  async verifyTotpChallengeAndLogin(params: {
    body: unknown;
    ip: string | null;
    userAgent: string | null;
    requestId?: string;
  }) {
    const log = createApiLogger("auth.2fa.login", { requestId: params.requestId });
    this.assertProdClientIp(params.ip);

    const parsed = TotpChallengeVerifySchema.safeParse(params.body);
    if (
      !parsed.success ||
      (!parsed.data.code?.trim() && !parsed.data.recoveryCode?.trim())
    ) {
      throw new AuthApiException(
        "A valid 6-digit authenticator code or recovery code is required.",
        400
      );
    }

    const challenge = await this.verifyTotpChallengeToken(
      parsed.data.challengeToken
    );
    if (!challenge) {
      throw new AuthApiException(
        "Two-factor challenge has expired or is invalid. Please sign in again.",
        401
      );
    }

    const reservation = this.reserveTotpOrThrow(challenge.sub, params.ip);
    try {
      const user = await this.prisma.user.findUnique({
        where: { id: challenge.sub },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          isActive: true,
          totpEnabled: true,
          totpSecretEncrypted: true,
          totpLastUsedStep: true,
        },
      });

      if (
        !user ||
        !user.isActive ||
        !user.totpEnabled ||
        (user.role !== "ADMIN" && user.role !== "SUPER_ADMIN")
      ) {
        reservation.recordFailure();
        throw new AuthApiException("Two-factor verification is not available.", 401);
      }

      const verified = await this.verifySecondFactorForUser({
        userId: user.id,
        totpSecretEncrypted: user.totpSecretEncrypted,
        totpLastUsedStep: user.totpLastUsedStep,
        code: parsed.data.code,
        recoveryCode: parsed.data.recoveryCode,
      });

      if (!verified) {
        reservation.recordFailure();
        log.warn(
          { event: "totp_login_failed", userId: user.id },
          "Invalid two-factor verification code"
        );
        await this.prisma.auditLog.create({
          data: {
            adminId: user.id,
            action: "TOTP_LOGIN_FAILED",
            entityType: "User",
            entityId: user.id,
          },
        });
        throw new AuthApiException(
          "Invalid or already used two-factor code.",
          401
        );
      }

      const now = new Date();
      const session = await this.createServerSession(user.id, {
        userAgent: params.userAgent,
        ipAddress: params.ip,
        twoFactorVerifiedAt: now,
      });
      const token = await this.createSessionToken({
        sub: user.id,
        sid: session.id,
        email: user.email,
        role: user.role as UserRoleType,
        name: user.name,
      });

      await this.prisma.auditLog.create({
        data: {
          adminId: user.id,
          action:
            verified.method === "recovery"
              ? "RECOVERY_CODE_USED"
              : "TOTP_LOGIN_VERIFIED",
          entityType: "User",
          entityId: user.id,
          newValues: { method: verified.method },
        },
      });

      reservation.commitSuccess();
      log.info(
        {
          event: "totp_login_success",
          userId: user.id,
          sessionId: session.id,
          method: verified.method,
        },
        "Privileged user completed 2FA authentication"
      );

      return {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role as UserRoleType,
        },
        token,
      };
    } catch (err) {
      if (!(err instanceof AuthApiException)) {
        reservation.release();
      }
      throw err;
    }
  }

  async setupTotp(ctx: SessionContext, requestId?: string) {
    if (ctx.user.role !== "ADMIN" && ctx.user.role !== "SUPER_ADMIN") {
      throw new AuthApiException(
        "Two-factor enrollment is restricted to administrative accounts.",
        403
      );
    }
    const user = await this.prisma.user.findUnique({
      where: { id: ctx.user.id },
      select: { id: true, email: true, totpEnabled: true },
    });
    if (!user) {
      throw new AuthApiException("User not found", 404);
    }
    if (user.totpEnabled) {
      throw new AuthApiException(
        "Two-factor authentication is already enabled.",
        409
      );
    }

    const provisioning = await generateTotpProvisioning(user.email);
    const encrypted = encryptTotpSecret(
      provisioning.secretBase32,
      loadApiEnv().totpEncryptionKey
    );

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        totpSecretEncrypted: encrypted,
        totpEnabled: false,
        totpLastUsedStep: null,
      },
    });

    createApiLogger("auth.2fa.setup", { requestId }).info(
      { event: "totp_setup_started", userId: user.id },
      "TOTP setup initiated"
    );

    return {
      qrCodeDataUrl: provisioning.qrCodeDataUrl,
      otpauthUri: provisioning.otpauthUri,
      manualEntryKey: provisioning.secretBase32,
    };
  }

  async verifyTotpSetup(
    ctx: SessionContext,
    body: unknown,
    ip: string | null = null,
    requestId?: string
  ) {
    if (ctx.user.role !== "ADMIN" && ctx.user.role !== "SUPER_ADMIN") {
      throw new AuthApiException("Forbidden", 403);
    }
    this.assertProdClientIp(ip);
    const parsed = TotpCodeSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthApiException("Enter a valid 6-digit authenticator code.", 400);
    }

    const reservation = this.reserveTotpOrThrow(ctx.user.id, ip);
    try {
      const user = await this.prisma.user.findUnique({
        where: { id: ctx.user.id },
        select: {
          id: true,
          totpEnabled: true,
          totpSecretEncrypted: true,
        },
      });
      if (!user || !user.totpSecretEncrypted) {
        reservation.release();
        throw new AuthApiException(
          "TOTP setup has not been started. Generate a QR code first.",
          400
        );
      }
      if (user.totpEnabled) {
        reservation.release();
        throw new AuthApiException(
          "Two-factor authentication is already enabled.",
          409
        );
      }

      const secretBase32 = decryptTotpSecret(
        user.totpSecretEncrypted,
        loadApiEnv().totpEncryptionKey
      );
      const check = verifyTotpCode({
        secretBase32,
        code: parsed.data.code,
        lastUsedStep: null,
      });
      if (!check.valid) {
        reservation.recordFailure();
        throw new AuthApiException(
          "Invalid authenticator code. Please try again.",
          400
        );
      }

      const recoveryCodes = generateRecoveryCodes(8);
      const now = new Date();

      await this.prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: {
            totpEnabled: true,
            totpEnrolledAt: now,
            totpLastUsedStep: check.matchedStep,
          },
        });
        await tx.userRecoveryCode.deleteMany({ where: { userId: user.id } });
        await tx.userRecoveryCode.createMany({
          data: recoveryCodes.map((c) => ({
            userId: user.id,
            codeHash: hashRecoveryCode(user.id, c),
          })),
        });
        await tx.session.update({
          where: { id: ctx.sessionId },
          data: { twoFactorVerifiedAt: now },
        });
        await tx.auditLog.create({
          data: {
            adminId: user.id,
            action: "TOTP_ENROLLED",
            entityType: "User",
            entityId: user.id,
          },
        });
      });

      reservation.commitSuccess();
      createApiLogger("auth.2fa.verify-setup", { requestId }).info(
        { event: "totp_enrolled", userId: user.id },
        "TOTP two-factor authentication enabled"
      );

      return {
        enabled: true,
        recoveryCodes,
      };
    } catch (err) {
      if (!(err instanceof AuthApiException)) {
        reservation.release();
      }
      throw err;
    }
  }

  async disableTotp(
    ctx: SessionContext,
    body: unknown,
    ip: string | null = null,
    requestId?: string
  ) {
    if (ctx.user.role !== "ADMIN" && ctx.user.role !== "SUPER_ADMIN") {
      throw new AuthApiException("Forbidden", 403);
    }
    this.assertProdClientIp(ip);
    const parsed = TotpDisableSchema.safeParse(body);
    if (
      !parsed.success ||
      (!parsed.data.code?.trim() && !parsed.data.recoveryCode?.trim())
    ) {
      throw new AuthApiException(
        "Current password and a 6-digit authenticator or recovery code are required.",
        400
      );
    }

    const reservation = this.reserveTotpOrThrow(ctx.user.id, ip);
    try {
      const user = await this.prisma.user.findUnique({
        where: { id: ctx.user.id },
        select: {
          id: true,
          passwordHash: true,
          totpEnabled: true,
          totpSecretEncrypted: true,
          totpLastUsedStep: true,
        },
      });
      if (!user || !user.totpEnabled) {
        reservation.release();
        throw new AuthApiException("Two-factor authentication is not enabled.", 400);
      }
      if (!(await this.verifyPassword(parsed.data.password, user.passwordHash))) {
        reservation.recordFailure();
        throw new AuthApiException("Current password is incorrect.", 403);
      }

      const verified = await this.verifySecondFactorForUser({
        userId: user.id,
        totpSecretEncrypted: user.totpSecretEncrypted,
        totpLastUsedStep: user.totpLastUsedStep,
        code: parsed.data.code,
        recoveryCode: parsed.data.recoveryCode,
      });
      if (!verified) {
        reservation.recordFailure();
        throw new AuthApiException(
          "Invalid two-factor or recovery code.",
          401
        );
      }

      const revokedOtherSessions = await this.prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: {
            totpEnabled: false,
            totpSecretEncrypted: null,
            totpEnrolledAt: null,
            totpLastUsedStep: null,
          },
        });
        await tx.userRecoveryCode.deleteMany({ where: { userId: user.id } });
        const revoked = await tx.session.updateMany({
          where: {
            userId: user.id,
            id: { not: ctx.sessionId },
            revokedAt: null,
          },
          data: {
            revokedAt: new Date(),
            revokedReason: "TOTP_DISABLED",
          },
        });
        await tx.auditLog.create({
          data: {
            adminId: user.id,
            action: "TOTP_DISABLED",
            entityType: "User",
            entityId: user.id,
            newValues: { revokedOtherSessions: revoked.count },
          },
        });
        return revoked.count;
      });

      reservation.commitSuccess();
      createApiLogger("auth.2fa.disable", { requestId }).info(
        { event: "totp_disabled", userId: user.id, revokedOtherSessions },
        "TOTP disabled and other sessions revoked"
      );

      return { disabled: true, revokedOtherSessions };
    } catch (err) {
      if (!(err instanceof AuthApiException)) {
        reservation.release();
      }
      throw err;
    }
  }

  async stepUpTotp(
    ctx: SessionContext,
    body: unknown,
    ip: string | null = null,
    requestId?: string
  ) {
    if (ctx.user.role !== "ADMIN" && ctx.user.role !== "SUPER_ADMIN") {
      throw new AuthApiException("Forbidden", 403);
    }
    this.assertProdClientIp(ip);
    const parsed = TotpStepUpSchema.safeParse(body);
    if (
      !parsed.success ||
      (!parsed.data.code?.trim() && !parsed.data.recoveryCode?.trim())
    ) {
      throw new AuthApiException(
        "A valid 6-digit authenticator or recovery code is required.",
        400
      );
    }

    const reservation = this.reserveTotpOrThrow(ctx.user.id, ip);
    try {
      const user = await this.prisma.user.findUnique({
        where: { id: ctx.user.id },
        select: {
          id: true,
          totpEnabled: true,
          totpSecretEncrypted: true,
          totpLastUsedStep: true,
        },
      });
      if (!user || !user.totpEnabled) {
        reservation.release();
        throw new AuthApiException("Two-factor authentication is not enabled.", 400);
      }

      const verified = await this.verifySecondFactorForUser({
        userId: user.id,
        totpSecretEncrypted: user.totpSecretEncrypted,
        totpLastUsedStep: user.totpLastUsedStep,
        code: parsed.data.code,
        recoveryCode: parsed.data.recoveryCode,
      });
      if (!verified) {
        reservation.recordFailure();
        throw new AuthApiException("Invalid two-factor code.", 401);
      }

      const now = new Date();
      await this.prisma.session.update({
        where: { id: ctx.sessionId },
        data: { twoFactorVerifiedAt: now },
      });

      reservation.commitSuccess();
      createApiLogger("auth.2fa.step-up", { requestId }).info(
        { event: "totp_step_up", userId: user.id, sessionId: ctx.sessionId },
        "2FA step-up verification completed"
      );

      return { verified: true, twoFactorVerifiedAt: now.toISOString() };
    } catch (err) {
      if (!(err instanceof AuthApiException)) {
        reservation.release();
      }
      throw err;
    }
  }
}

export class LoginRateLimitException extends AuthApiException {
  constructor(
    message: string,
    public readonly retryAfterSeconds: number
  ) {
    super(message, 429);
  }
}
