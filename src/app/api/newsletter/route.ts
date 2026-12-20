import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const newsletterSchema = z.object({
  email: z.string().email("Please enter a valid email address"),
});

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const rl = checkRateLimit(`newsletter:${ip}`, 10, 60_000);
    if (!rl.allowed) {
      return NextResponse.json({ error: "Too many requests" }, { status: 429 });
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

    return NextResponse.json({ ok: true, subscribed: true });
  } catch (error) {
    console.error("POST /api/newsletter error:", error);
    return NextResponse.json({ error: "Subscription failed" }, { status: 500 });
  }
}
