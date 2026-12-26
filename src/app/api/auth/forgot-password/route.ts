import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { hashPassword, revokeAllUserSessions } from "@/lib/auth";
import { checkRateLimit, getClientIp, hashRateLimitIdentifier } from "@/lib/rate-limit";
import { sendEmail } from "@/lib/email";
import { env } from "@/lib/env";
import { attachRequestId, createLogger, getRequestId } from "@/lib/logger";
import { captureException } from "@/lib/error-monitoring";

const forgotSchema = z.object({
  email: z.string().email(),
});

function hashResetToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function getResetTtlMs(): number {
  const mins = Number(process.env.RESET_TOKEN_TTL_MINUTES || "30");
  const safeMins = Number.isFinite(mins) && mins >= 5 && mins <= 120 ? mins : 30;
  return safeMins * 60 * 1000;
}

export async function POST(request: Request) {
  const requestId = getRequestId(request);
  const log = createLogger("api.auth.forgot-password", { requestId });

  try {
    const ip = getClientIp(request);
    if (process.env.NODE_ENV === "production" && !ip) {
      return attachRequestId(
        NextResponse.json({ error: "Client IP could not be verified." }, { status: 403 }),
        requestId
      );
    }
    if (ip) {
      const ipLimit = checkRateLimit(`forgot:ip:${ip}`, 5, 60_000);
      if (!ipLimit.allowed) {
        return attachRequestId(
          NextResponse.json({ error: "Too many requests" }, { status: 429 }),
          requestId
        );
      }
    }

    const body = await request.json();
    const parsed = forgotSchema.safeParse(body);
    if (!parsed.success) {
      return attachRequestId(
        NextResponse.json({ error: "Valid email is required" }, { status: 400 }),
        requestId
      );
    }

    const email = parsed.data.email.toLowerCase().trim();
    const emailLimit = checkRateLimit(
      `forgot:email:${hashRateLimitIdentifier(email)}`,
      3,
      15 * 60_000
    );
    if (!emailLimit.allowed) {
      // Return identical generic response to prevent account enumeration while throttling
      return attachRequestId(
        NextResponse.json({
          message: "If an account exists for that email, a password reset link has been sent.",
        }),
        requestId
      );
    }

    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, isActive: true },
    });

    if (user && user.isActive) {
      const rawToken = crypto.randomBytes(32).toString("hex");
      const tokenHash = hashResetToken(rawToken);
      const resetTokenExpiry = new Date(Date.now() + getResetTtlMs());
      await prisma.user.update({
        where: { id: user.id },
        data: { resetToken: tokenHash, resetTokenExpiry },
      });
      const resetUrl = `${env.APP_URL}/reset-password?token=${rawToken}`;
      void sendEmail({
        to: email,
        subject: "Reset your Crescent password",
        title: "Password Reset Request",
        bodyHtml: `<p>Click the button below to reset your Crescent account password. This link expires shortly and can only be used once.</p>`,
        cta: { label: "Reset Password", url: resetUrl },
      }).catch(() => {});
      log.info({ event: "password_reset_requested", userId: user.id }, "Password reset token issued");
    }

    return attachRequestId(
      NextResponse.json({
        message: "If an account exists for that email, a password reset link has been sent.",
      }),
      requestId
    );
  } catch (error) {
    log.error({ err: error }, "Forgot password error");
    void captureException(error, { component: "api.auth.forgot-password", requestId });
    return attachRequestId(
      NextResponse.json({ error: "Request failed" }, { status: 500 }),
      requestId
    );
  }
}

export async function PUT(request: Request) {
  const requestId = getRequestId(request);
  const log = createLogger("api.auth.forgot-password", { requestId });

  try {
    const ip = getClientIp(request);
    if (process.env.NODE_ENV === "production" && !ip) {
      return attachRequestId(
        NextResponse.json({ error: "Client IP could not be verified." }, { status: 403 }),
        requestId
      );
    }
    if (ip) {
      const rl = checkRateLimit(`reset:ip:${ip}`, 10, 60_000);
      if (!rl.allowed) {
        return attachRequestId(
          NextResponse.json({ error: "Too many password reset attempts. Please wait a minute." }, { status: 429 }),
          requestId
        );
      }
    }

    const body = await request.json();
    const schema = z.object({
      token: z.string().min(10).max(256),
      password: z.string().min(8).max(128),
    });
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return attachRequestId(
        NextResponse.json({ error: "Invalid token or password" }, { status: 400 }),
        requestId
      );
    }

    const now = new Date();
    const tokenHash = hashResetToken(parsed.data.token.trim());
    if (!ip) {
      const tokLimit = checkRateLimit(`reset:tok:${tokenHash.slice(0, 32)}`, 5, 15 * 60_000);
      if (!tokLimit.allowed) {
        return attachRequestId(
          NextResponse.json({ error: "Too many password reset attempts. Please wait a minute." }, { status: 429 }),
          requestId
        );
      }
    }
    const user = await prisma.user.findFirst({
      where: {
        resetToken: tokenHash,
        resetTokenExpiry: { gt: now },
        isActive: true,
      },
      select: { id: true },
    });

    if (!user) {
      return attachRequestId(
        NextResponse.json(
          { error: "Reset link is invalid or has expired." },
          { status: 400 }
        ),
        requestId
      );
    }

    const passwordHash = await hashPassword(parsed.data.password);

    // Atomic one-time token consumption prevents concurrent replay
    const consumed = await prisma.$transaction(async (tx) => {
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
      return attachRequestId(
        NextResponse.json(
          { error: "Reset link has already been used or expired." },
          { status: 400 }
        ),
        requestId
      );
    }

    const revoked = await revokeAllUserSessions(user.id, "PASSWORD_RESET");
    log.info(
      { event: "password_reset", userId: user.id, revokedSessions: revoked },
      "Password reset completed and sessions revoked"
    );

    return attachRequestId(
      NextResponse.json({ message: "Password updated successfully." }),
      requestId
    );
  } catch (error) {
    log.error({ err: error }, "Reset password error");
    void captureException(error, { component: "api.auth.forgot-password", requestId });
    return attachRequestId(
      NextResponse.json({ error: "Reset failed" }, { status: 500 }),
      requestId
    );
  }
}
