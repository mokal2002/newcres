import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin";
import { AuthError } from "@/lib/auth";
import { getProviderEntitlementSummary } from "@/lib/entitlements";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin();
    const { id } = await params;

    const provider = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        name: true,
        firstName: true,
        lastName: true,
        phone: true,
        avatarUrl: true,
        role: true,
        bio: true,
        address: true,
        city: true,
        country: true,
        businessName: true,
        isVerifiedProvider: true,
        isActive: true,
        payoutMethod: true,
        walletBalance: true,
        servicePinCodes: true,
        createdAt: true,
        updatedAt: true,
        verificationRequests: {
          orderBy: { createdAt: "desc" },
          take: 10,
        },
        services: {
          orderBy: { createdAt: "desc" },
          include: {
            category: { select: { id: true, name: true, slug: true } },
            _count: { select: { bookings: true, reviews: true } },
          },
        },
        staffMembers: {
          orderBy: { createdAt: "desc" },
          include: {
            _count: { select: { bookings: true } },
          },
        },
        providerBookings: {
          orderBy: { createdAt: "desc" },
          take: 30,
          include: {
            service: { select: { id: true, title: true, slug: true } },
            customer: { select: { id: true, name: true, email: true } },
            staff: { select: { id: true, name: true, role: true } },
          },
        },
        payouts: {
          orderBy: { createdAt: "desc" },
          take: 20,
        },
        walletLedgers: {
          orderBy: { createdAt: "desc" },
          take: 20,
        },
      },
    });

    if (!provider) {
      return NextResponse.json({ error: "Provider not found" }, { status: 404 });
    }

    const [reviews, commissionsAgg, auditLogs, entitlements] = await Promise.all([
      prisma.review.findMany({
        where: { service: { providerId: id } },
        orderBy: { createdAt: "desc" },
        take: 20,
        include: {
          author: { select: { id: true, name: true } },
          service: { select: { id: true, title: true } },
        },
      }),
      prisma.commission.aggregate({
        where: { providerId: id },
        _sum: { grossAmount: true, feeAmount: true, netAmount: true },
        _count: { _all: true },
      }),
      prisma.auditLog.findMany({
        where: { entityId: id },
        orderBy: { createdAt: "desc" },
        take: 20,
        include: {
          admin: { select: { id: true, name: true, email: true } },
        },
      }),
      getProviderEntitlementSummary(prisma, id),
    ]);

    return NextResponse.json({
      provider,
      reviews,
      entitlements,
      financialSummary: {
        grossAmount: Number(commissionsAgg._sum.grossAmount ?? 0),
        feeAmount: Number(commissionsAgg._sum.feeAmount ?? 0),
        netAmount: Number(commissionsAgg._sum.netAmount ?? 0),
        commissionCount: commissionsAgg._count._all,
      },
      auditLogs,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    const { createLogger } = await import("@/lib/logger");
    createLogger("api.admin.providers.detail").error({ err }, "GET /api/admin/providers/[id] error");
    return NextResponse.json({ error: "Failed to load provider details" }, { status: 500 });
  }
}
