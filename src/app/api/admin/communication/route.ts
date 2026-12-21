import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, logAdminAction } from "@/lib/admin";
import { AuthError } from "@/lib/auth";
import { sendEmail } from "@/lib/email";

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const kind = new URL(request.url).searchParams.get("kind") || "messages";

    if (kind === "messages") {
      const conversations = await prisma.conversation.findMany({
        orderBy: { lastMessageAt: "desc" },
        take: 50,
        include: {
          customer: { select: { name: true, email: true } },
          provider: { select: { name: true, businessName: true, email: true } },
          service: { select: { title: true } },
          _count: { select: { messages: true } },
        },
      });
      return NextResponse.json({ conversations });
    }
    if (kind === "notifications") {
      const notifications = await prisma.notification.findMany({
        orderBy: { createdAt: "desc" },
        take: 100,
        include: { user: { select: { name: true, email: true, role: true } } },
      });
      return NextResponse.json({ notifications });
    }
    if (kind === "contact-messages") {
      // Combine ContactMessage table + legacy PlatformSetting contact_inquiry_* records
      const [dbMessages, legacySettings] = await Promise.all([
        prisma.contactMessage.findMany({ orderBy: { createdAt: "desc" } }),
        prisma.platformSetting.findMany({
          where: { key: { startsWith: "contact_inquiry_" } },
          orderBy: { updatedAt: "desc" },
        }),
      ]);
      const legacy = legacySettings.map((s) => {
        const val = s.value as { name?: string; email?: string; message?: string; createdAt?: string };
        return {
          id: s.key,
          name: val.name || "Visitor",
          email: val.email || "—",
          message: val.message || "",
          status: "UNREAD",
          reply: null,
          createdAt: val.createdAt || s.updatedAt.toISOString(),
          isLegacy: true,
        };
      });
      return NextResponse.json({ messages: [...dbMessages, ...legacy] });
    }
    if (kind === "email-templates") {
      return NextResponse.json({ templates: await prisma.emailTemplate.findMany({ orderBy: { key: "asc" } }) });
    }
    if (kind === "sms-templates") {
      return NextResponse.json({ templates: await prisma.smsTemplate.findMany({ orderBy: { key: "asc" } }) });
    }
    return NextResponse.json({ error: "Unknown communication kind" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: "Failed to load communication data" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin();
    const body = await request.json();

    if (body.kind === "email-template") {
      const tpl = await prisma.emailTemplate.upsert({
        where: { key: body.key },
        create: {
          key: body.key,
          name: body.name,
          subject: body.subject,
          body: body.body,
          variables: Array.isArray(body.variables) ? body.variables : [],
        },
        update: {
          name: body.name,
          subject: body.subject,
          body: body.body,
          isActive: body.isActive ?? true,
        },
      });
      await logAdminAction({ adminId: admin.id, action: "SAVE_EMAIL_TEMPLATE", entityType: "EmailTemplate", entityId: tpl.id });
      return NextResponse.json({ template: tpl }, { status: 201 });
    }

    if (body.kind === "sms-template") {
      const tpl = await prisma.smsTemplate.upsert({
        where: { key: body.key },
        create: {
          key: body.key,
          name: body.name,
          body: body.body,
          variables: Array.isArray(body.variables) ? body.variables : [],
        },
        update: {
          name: body.name,
          body: body.body,
          isActive: body.isActive ?? true,
        },
      });
      await logAdminAction({ adminId: admin.id, action: "SAVE_SMS_TEMPLATE", entityType: "SmsTemplate", entityId: tpl.id });
      return NextResponse.json({ template: tpl }, { status: 201 });
    }

    if (body.kind === "reply-contact") {
      await sendEmail({
        to: body.email,
        subject: "Re: Your Crescent Support Inquiry",
        title: "Crescent Support Reply",
        bodyHtml: `<p>${String(body.reply || "").replace(/\n/g, "<br/>")}</p>`,
      }).catch(() => {});

      if (!String(body.id).startsWith("contact_inquiry_")) {
        await prisma.contactMessage.update({
          where: { id: body.id },
          data: { status: "REPLIED", reply: body.reply, repliedBy: admin.id, repliedAt: new Date() },
        });
      }
      await logAdminAction({ adminId: admin.id, action: "REPLY_CONTACT_MESSAGE", entityType: "ContactMessage", entityId: body.id });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Invalid kind" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: "Communication action failed" }, { status: 500 });
  }
}
