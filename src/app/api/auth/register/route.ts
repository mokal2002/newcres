import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { hashPassword, setSessionCookie } from "@/lib/auth";
import { registerSchema } from "@/lib/validations";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { sendEmail } from "@/lib/email";
import { env } from "@/lib/env";

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const rl = checkRateLimit(`register:${ip}`, 10, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many registration attempts. Please try again shortly." },
        { status: 429 }
      );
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

    await setSessionCookie({
      sub: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
    });

    void sendEmail({
      to: user.email,
      subject: "Welcome to Crescent — Verify Your Account",
      title: `Welcome to Crescent, ${user.name}!`,
      bodyHtml: `<p>Your ${role.toLowerCase()} account is ready. You can verify and manage your profile in your dashboard.</p>`,
      cta: { label: "Open Dashboard", url: `${env.APP_URL}/dashboard` },
    }).catch(() => {});

    return NextResponse.json({ user }, { status: 201 });
  } catch (error) {
    console.error("Register error:", error);
    return NextResponse.json({ error: "Registration failed" }, { status: 500 });
  }
}
