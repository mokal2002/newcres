import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { hashPassword, revokeAllUserSessions } from "@/lib/auth";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { sendEmail } from "@/lib/email";
import { env } from "@/lib/env";
import { attachRequestId, createLogger, getRequestId } from "@/lib/logger";
import { captureException } from "@/lib/error-monitoring";

const forgotSchema = z.object({
  email: z.string().email(),
});

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const rl = checkRateLimit(`forgot:${ip}`, 5, 60_000);
    if (!rl.allowed) {
      return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    }

    const body = await request.json();
    const parsed = forgotSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Valid email is required" }, { status: 400 });
    }

    const email = parsed.data.email.toLowerCase().trim();
    const user = await prisma.user.findUnique({ where: { email } });

    if (user) {
      const resetToken = crypto.randomBytes(24).toString("hex");
      const resetTokenExpiry = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
      await prisma.user.update({
        where: { id: user.id },
        data: { resetToken, resetTokenExpiry },
      });
      const resetUrl = `${env.APP_URL}/reset-password?token=${resetToken}`;
      void sendEmail({
        to: email,
        subject: "Reset your Crescent password",
        title: "Password Reset Request",
        bodyHtml: `<p>Click the button below to reset your Crescent account password. This link expires in 1 hour.</p>`,
        cta: { label: "Reset Password", url: resetUrl },
      }).catch(() => {});
    }

    return NextResponse.json({
      message: "If an account exists for that email, a password reset link has been sent.",
    });
  } catch (error) {
    const requestId = getRequestId(request);
    createLogger("api.auth.forgot-password", { requestId }).error(
      { err: error },
      "Forgot password error"
    );
    void captureException(error, { component: "api.auth.forgot-password", requestId });
    return attachRequestId(
      NextResponse.json({ error: "Request failed" }, { status: 500 }),
      requestId
    );
  }
}

export async function PUT(request: Request) {
  try {
    const body = await request.json();
    const schema = z.object({
      token: z.string().min(10),
      password: z.string().min(8),
    });
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid token or password" }, { status: 400 });
    }

    const user = await prisma.user.findFirst({
      where: {
        resetToken: parsed.data.token,
        resetTokenExpiry: { gt: new Date() },
      },
    });

    if (!user) {
      return NextResponse.json(
        { error: "Reset link is invalid or has expired." },
        { status: 400 }
      );
    }

    const passwordHash = await hashPassword(parsed.data.password);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        resetToken: null,
        resetTokenExpiry: null,
      },
    });

    const revoked = await revokeAllUserSessions(user.id, "PASSWORD_RESET");
    const requestId = getRequestId(request);
    createLogger("api.auth.forgot-password", { requestId }).info(
      { event: "password_reset", userId: user.id, revokedSessions: revoked },
      "Password reset completed and sessions revoked"
    );

    return attachRequestId(
      NextResponse.json({ message: "Password updated successfully." }),
      requestId
    );
  } catch (error) {
    const requestId = getRequestId(request);
    createLogger("api.auth.forgot-password", { requestId }).error(
      { err: error },
      "Reset password error"
    );
    void captureException(error, { component: "api.auth.forgot-password", requestId });
    return attachRequestId(
      NextResponse.json({ error: "Reset failed" }, { status: 500 }),
      requestId
    );
  }
}
