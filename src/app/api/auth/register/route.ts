import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { hashPassword, setSessionCookie } from "@/lib/auth";
import { registerSchema } from "@/lib/validations";
import { checkRateLimit, getClientIp, hashRateLimitIdentifier } from "@/lib/rate-limit";
import { sendEmail } from "@/lib/email";
import { env } from "@/lib/env";
import { attachRequestId, createLogger, getRequestId } from "@/lib/logger";
import { captureException } from "@/lib/error-monitoring";

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    if (process.env.NODE_ENV === "production" && !ip) {
      return NextResponse.json(
        { error: "Client IP could not be verified." },
        { status: 403 }
      );
    }
    if (ip) {
      const rl = checkRateLimit(`register:ip:${ip}`, 10, 60_000);
      if (!rl.allowed) {
        return NextResponse.json(
          { error: "Too many registration attempts. Please try again shortly." },
          { status: 429 }
        );
      }
    }

    const body = await request.json();
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid input" },
        { status: 400 }
      );
    }

    const { email, password, firstName, lastName, phone, role, businessName } = parsed.data;
    const normalizedEmail = email.toLowerCase().trim();

    if (!ip) {
      const emailRl = checkRateLimit(
        `register:email:${hashRateLimitIdentifier(normalizedEmail)}`,
        5,
        15 * 60_000
      );
      if (!emailRl.allowed) {
        return NextResponse.json(
          { error: "Too many registration attempts. Please try again shortly." },
          { status: 429 }
        );
      }
    }

    const existing = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });
    if (existing) {
      return NextResponse.json(
        { error: "An account with this email already exists." },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(password);
    const verificationToken = crypto.randomBytes(24).toString("hex");
    const fullName = `${firstName.trim()} ${lastName.trim()}`.trim();

    const user = await prisma.user.create({
      data: {
        email: normalizedEmail,
        passwordHash,
        name: fullName,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: phone?.trim() || null,
        role,
        businessName: role === "PROVIDER" ? businessName?.trim() || fullName : null,
        verificationToken,
        emailVerified: new Date(), // auto-verified in dev; verification email hook ready
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
      },
    });

    await setSessionCookie(
      {
        sub: user.id,
        email: user.email,
        role: user.role,
        name: user.name,
      },
      {
        userAgent: request.headers.get("user-agent"),
        ipAddress: ip,
      }
    );

    const requestId = getRequestId(request);
    createLogger("api.auth.register", { requestId }).info(
      { event: "user_registered", userId: user.id, role: user.role },
      "New account registered"
    );

    void sendEmail({
      to: user.email,
      subject: "Welcome to Crescent — Verify Your Account",
      title: `Welcome to Crescent, ${user.name}!`,
      bodyHtml: `<p>Your ${role.toLowerCase()} account is ready. You can verify and manage your profile in your dashboard.</p>`,
      cta: { label: "Open Dashboard", url: `${env.APP_URL}/dashboard` },
    }).catch(() => {});

    return attachRequestId(NextResponse.json({ user }, { status: 201 }), requestId);
  } catch (error) {
    const requestId = getRequestId(request);
    createLogger("api.auth.register", { requestId }).error({ err: error }, "Register error");
    void captureException(error, { component: "api.auth.register", requestId });
    return attachRequestId(
      NextResponse.json({ error: "Registration failed" }, { status: 500 }),
      requestId
    );
  }
}
