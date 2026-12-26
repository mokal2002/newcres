import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, getClientIp, hashRateLimitIdentifier } from "@/lib/rate-limit";
import { sendEmail } from "@/lib/email";

const contactSchema = z.object({
  name: z.string().min(2, "Name is required").max(100),
  email: z.string().email("Valid email is required"),
  message: z.string().min(10, "Message must be at least 10 characters").max(2000),
});

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    if (process.env.NODE_ENV === "production" && !ip) {
      return NextResponse.json({ error: "Client IP could not be verified." }, { status: 403 });
    }
    if (ip) {
      const rl = checkRateLimit(`contact:ip:${ip}`, 5, 60_000);
      if (!rl.allowed) {
        return NextResponse.json({ error: "Too many submissions. Please wait." }, { status: 429 });
      }
    }

    const body = await request.json();
    const parsed = contactSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid contact form data" },
        { status: 400 }
      );
    }

    if (!ip) {
      const emailRl = checkRateLimit(
        `contact:email:${hashRateLimitIdentifier(parsed.data.email)}`,
        5,
        15 * 60_000
      );
      if (!emailRl.allowed) {
        return NextResponse.json({ error: "Too many submissions. Please wait." }, { status: 429 });
      }
    }

    const key = `contact_inquiry_${Date.now()}`;
    await prisma.platformSetting.create({
      data: {
        key,
        value: {
          ...parsed.data,
          createdAt: new Date().toISOString(),
        },
      },
    });

    void sendEmail({
      to: parsed.data.email,
      subject: "We received your Crescent inquiry",
      title: "Support Request Received",
      bodyHtml: `<p>Hi ${parsed.data.name}, thank you for contacting Crescent Support. We will reply shortly.</p>`,
    }).catch(() => {});

    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    const { createLogger } = await import("@/lib/logger");
    createLogger("api.contact").error({ err: error }, "POST /api/contact error");
    return NextResponse.json({ error: "Failed to submit inquiry" }, { status: 500 });
  }
}
