import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, logAdminAction } from "@/lib/admin";
import { AuthError } from "@/lib/auth";

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const { searchParams } = new URL(request.url);
    const kind = searchParams.get("kind") || "plans";

    if (kind === "plans") {
      const [plans, providers] = await Promise.all([
        prisma.membershipPlan.findMany({
          orderBy: { price: "asc" },
          include: { _count: { select: { subscriptions: true } } },
        }),
        prisma.user.findMany({
          where: { role: "PROVIDER", isActive: true },
          select: { id: true, name: true, businessName: true },
        }),
      ]);
      return NextResponse.json({ plans, providers });
    }

    if (kind === "addons") {
      const addons = await prisma.membershipAddon.findMany({ orderBy: { price: "asc" } });
      return NextResponse.json({ addons });
    }

    if (kind === "transactions") {
      const [transactions, subscriptions] = await Promise.all([
        prisma.membershipTransaction.findMany({
          orderBy: { createdAt: "desc" },
          include: { subscription: { include: { plan: { select: { name: true } }, provider: { select: { name: true, businessName: true } } } } },
        }),
        prisma.providerSubscription.findMany({
          orderBy: { createdAt: "desc" },
          include: {
            plan: { select: { name: true } },
            provider: { select: { name: true, businessName: true, email: true } },
          },
        }),
      ]);
      return NextResponse.json({ transactions, subscriptions });
    }

    return NextResponse.json({ error: "Invalid membership kind" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load membership data" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin();
    const body = await request.json();

    if (body.kind === "plan") {
      const slug = String(body.name || "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const plan = await prisma.membershipPlan.create({
        data: {
          name: body.name,
          slug: `${slug}-${Date.now().toString(36)}`,
          price: Number(body.price),
          durationDays: Number(body.durationDays || 30),
          maxServices: Number(body.maxServices || 10),
          features: Array.isArray(body.features) ? body.features : [],
          isActive: body.isActive ?? true,
        },
      });
      await logAdminAction({
        adminId: admin.id,
        action: "CREATE_MEMBERSHIP_PLAN",
        entityType: "MembershipPlan",
        entityId: plan.id,
      });
      return NextResponse.json({ plan }, { status: 201 });
    }

    if (body.kind === "addon") {
      const addon = await prisma.membershipAddon.create({
        data: {
          name: body.name,
          description: body.description || null,
          price: Number(body.price),
          durationDays: Number(body.durationDays || 30),
          isActive: body.isActive ?? true,
        },
      });
      await logAdminAction({
        adminId: admin.id,
        action: "CREATE_MEMBERSHIP_ADDON",
        entityType: "MembershipAddon",
        entityId: addon.id,
      });
      return NextResponse.json({ addon }, { status: 201 });
    }

    if (body.kind === "assign") {
      const plan = await prisma.membershipPlan.findUnique({ where: { id: body.planId } });
      if (!plan) return NextResponse.json({ error: "Plan not found" }, { status: 404 });
      const endsAt = new Date(Date.now() + plan.durationDays * 86_400_000);
      const sub = await prisma.$transaction(async (tx) => {
        const s = await tx.providerSubscription.create({
          data: {
            providerId: body.providerId,
            planId: plan.id,
            status: "ACTIVE",
            endsAt,
          },
        });
        await tx.membershipTransaction.create({
          data: {
            subscriptionId: s.id,
            providerId: body.providerId,
            amount: plan.price,
            status: "PAID",
            method: "MANUAL_ASSIGNMENT",
            reference: `SUB-${Date.now().toString(36).toUpperCase()}`,
          },
        });
        return s;
      });
      await logAdminAction({
        adminId: admin.id,
        action: "ASSIGN_MEMBERSHIP",
        entityType: "ProviderSubscription",
        entityId: sub.id,
        newValues: { providerId: body.providerId, planId: plan.id },
      });
      return NextResponse.json({ subscription: sub }, { status: 201 });
    }

    return NextResponse.json({ error: "Invalid kind" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Membership operation failed" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const admin = await requireAdmin();
    const { kind, id, isActive } = await request.json();
    if (kind === "plan") {
      const plan = await prisma.membershipPlan.update({ where: { id }, data: { isActive } });
      await logAdminAction({ adminId: admin.id, action: "TOGGLE_MEMBERSHIP_PLAN", entityType: "MembershipPlan", entityId: id, newValues: { isActive } });
      return NextResponse.json({ plan });
    }
    if (kind === "addon") {
      const addon = await prisma.membershipAddon.update({ where: { id }, data: { isActive } });
      await logAdminAction({ adminId: admin.id, action: "TOGGLE_MEMBERSHIP_ADDON", entityType: "MembershipAddon", entityId: id, newValues: { isActive } });
      return NextResponse.json({ addon });
    }
    return NextResponse.json({ error: "Invalid kind" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Update failed" }, { status: 500 });
  }
}
