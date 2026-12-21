import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, logAdminAction } from "@/lib/admin";
import { AuthError } from "@/lib/auth";
import { sendEmail } from "@/lib/email";

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const kind = new URL(request.url).searchParams.get("kind") || "coupons";

    if (kind === "coupons") {
      return NextResponse.json({ coupons: await prisma.coupon.findMany({ orderBy: { createdAt: "desc" } }) });
    }
    if (kind === "newsletter") {
      const row = await prisma.platformSetting.findUnique({ where: { key: "newsletter_subscribers" } });
      const emails = Array.isArray((row?.value as { emails?: string[] } | null)?.emails)
        ? (row?.value as { emails: string[] }).emails
        : [];
      return NextResponse.json({ emails });
    }
    if (kind === "announcements") {
      return NextResponse.json({ announcements: await prisma.announcement.findMany({ orderBy: { createdAt: "desc" } }) });
    }
    return NextResponse.json({ error: "Unknown marketing kind" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: "Failed to load marketing data" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin();
    const body = await request.json();

    if (body.kind === "coupon") {
      const coupon = await prisma.coupon.create({
        data: {
          code: String(body.code).toUpperCase().trim(),
          discountType: body.discountType === "FIXED" ? "FIXED" : "PERCENT",
          discountValue: Number(body.discountValue),
          minBookingAmount: Number(body.minBookingAmount || 0),
          usageLimit: Number(body.usageLimit || 100),
          perUserLimit: Number(body.perUserLimit || 1),
          endsAt: body.endsAt ? new Date(body.endsAt) : null,
        },
      });
      await logAdminAction({ adminId: admin.id, action: "CREATE_COUPON", entityType: "Coupon", entityId: coupon.id });
      return NextResponse.json({ coupon }, { status: 201 });
    }

    if (body.kind === "announcement") {
      const announcement = await prisma.announcement.create({
        data: {
          title: body.title,
          body: body.body,
          targetRole: body.targetRole || "ALL",
          createdBy: admin.id,
        },
      });
      // Optionally fan out in-app notifications
      const users = await prisma.user.findMany({
        where: body.targetRole && body.targetRole !== "ALL" ? { role: body.targetRole, isActive: true } : { isActive: true },
        select: { id: true },
        take: 200,
      });
      if (users.length > 0) {
        await prisma.notification.createMany({
          data: users.map((u) => ({
            userId: u.id,
            title: body.title,
            body: body.body,
            type: "ANNOUNCEMENT",
          })),
        });
      }
      await logAdminAction({ adminId: admin.id, action: "CREATE_ANNOUNCEMENT", entityType: "Announcement", entityId: announcement.id });
      return NextResponse.json({ announcement, notifiedCount: users.length }, { status: 201 });
    }

    if (body.kind === "campaign") {
      const row = await prisma.platformSetting.findUnique({ where: { key: "newsletter_subscribers" } });
      const emails = Array.isArray((row?.value as { emails?: string[] } | null)?.emails)
        ? (row?.value as { emails: string[] }).emails
        : [];
      let sent = 0;
      for (const email of emails.slice(0, 50)) {
        await sendEmail({
          to: email,
          subject: body.subject,
          title: body.subject,
          bodyHtml: `<p>${String(body.content || "").replace(/\n/g, "<br/>")}</p>`,
        }).catch(() => {});
        sent += 1;
      }
      await logAdminAction({ adminId: admin.id, action: "SEND_NEWSLETTER_CAMPAIGN", entityType: "Newsletter", newValues: { subject: body.subject, sent } });
      return NextResponse.json({ ok: true, sent });
    }

    return NextResponse.json({ error: "Invalid marketing kind" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: "Marketing action failed" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const admin = await requireAdmin();
    const { kind, id, isActive } = await request.json();
    if (kind === "coupon") {
      const coupon = await prisma.coupon.update({ where: { id }, data: { isActive } });
      await logAdminAction({ adminId: admin.id, action: "TOGGLE_COUPON", entityType: "Coupon", entityId: id, newValues: { isActive } });
      return NextResponse.json({ coupon });
    }
    if (kind === "announcement") {
      const announcement = await prisma.announcement.update({ where: { id }, data: { isActive } });
      return NextResponse.json({ announcement });
    }
    return NextResponse.json({ error: "Invalid kind" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: "Update failed" }, { status: 500 });
  }
}
