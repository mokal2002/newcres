import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, getClientIp, hashRateLimitIdentifier } from "@/lib/rate-limit";
import { sendEmail } from "@/lib/email";
import { env } from "@/lib/env";

const newsletterSchema = z.object({
  email: z.string().email("Please enter a valid email address"),
});

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    if (process.env.NODE_ENV === "production" && !ip) {
      return NextResponse.json({ error: "Client IP could not be verified." }, { status: 403 });
    }
    if (ip) {
      const rl = checkRateLimit(`newsletter:ip:${ip}`, 10, 60_000);
      if (!rl.allowed) {
        return NextResponse.json({ error: "Too many requests" }, { status: 429 });
      }
    }

    const body = await request.json();
    const parsed = newsletterSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid email" },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase().trim();
    if (!ip) {
      const emailRl = checkRateLimit(
        `newsletter:email:${hashRateLimitIdentifier(email)}`,
        5,
        15 * 60_000
      );
      if (!emailRl.allowed) {
        return NextResponse.json({ error: "Too many requests" }, { status: 429 });
      }
    }
    const existing = await prisma.platformSetting.findUnique({
      where: { key: "newsletter_subscribers" },
    });
    const list = Array.isArray((existing?.value as { emails?: string[] } | null)?.emails)
      ? ((existing?.value as { emails: string[] }).emails)
      : [];

    if (!list.includes(email)) {
      list.push(email);
      await prisma.platformSetting.upsert({
        where: { key: "newsletter_subscribers" },
        create: { key: "newsletter_subscribers", value: { emails: list } },
        update: { value: { emails: list } },
      });
    }

    void sendEmail({
      to: email,
      subject: "Welcome to Crescent Updates",
      title: "Subscription Confirmed",
      bodyHtml: `<p>Thank you for subscribing to Crescent Marketplace updates.</p><p style="font-size:12px;color:#6b7280;">To unsubscribe at any time, <a href="${env.APP_URL}/api/newsletter?unsubscribe=${encodeURIComponent(email)}">click here</a>.</p>`,
    }).catch(() => {});

    return NextResponse.json({ ok: true, subscribed: true });
  } catch (error) {
    const { createLogger } = await import("@/lib/logger");
    createLogger("api.newsletter").error({ err: error }, "POST /api/newsletter error");
    return NextResponse.json({ error: "Subscription failed" }, { status: 500 });
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const unsubscribeEmail = searchParams.get("unsubscribe")?.toLowerCase().trim();
  if (!unsubscribeEmail) {
    return NextResponse.json({ error: "Missing unsubscribe email" }, { status: 400 });
  }

  const existing = await prisma.platformSetting.findUnique({
    where: { key: "newsletter_subscribers" },
  });
  const list = Array.isArray((existing?.value as { emails?: string[] } | null)?.emails)
    ? ((existing?.value as { emails: string[] }).emails)
    : [];
  const filtered = list.filter((e) => e !== unsubscribeEmail);

  await prisma.platformSetting.upsert({
    where: { key: "newsletter_subscribers" },
    create: { key: "newsletter_subscribers", value: { emails: filtered } },
    update: { value: { emails: filtered } },
  });

  return NextResponse.json({ ok: true, unsubscribed: unsubscribeEmail });
}
