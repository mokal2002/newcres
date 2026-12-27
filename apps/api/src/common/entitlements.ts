import type { Prisma, PrismaClient } from "@crescent/db";

type DbClient = PrismaClient | Prisma.TransactionClient;

export class EntitlementError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function getProviderEntitlementSummary(
  db: DbClient,
  providerId: string
) {
  const now = new Date();
  const [provider, usedServices, subscriptions] = await Promise.all([
    db.user.findUnique({
      where: { id: providerId },
      select: { id: true, isActive: true, isVerifiedProvider: true },
    }),
    db.service.count({
      where: { providerId, status: { not: "ARCHIVED" } },
    }),
    db.providerSubscription.findMany({
      where: { providerId },
      orderBy: { createdAt: "desc" },
      include: { plan: true },
    }),
  ]);

  if (!provider) {
    throw new EntitlementError(
      404,
      "PROVIDER_NOT_FOUND",
      "Provider account not found."
    );
  }

  const activeSubscription =
    subscriptions.find(
      (s) =>
        s.status === "ACTIVE" &&
        s.startsAt <= now &&
        s.endsAt > now &&
        s.plan.isActive
    ) || null;

  const latestSubscription = subscriptions[0] || null;
  const hasAnySubscription = subscriptions.length > 0;
  const isExpiredOrInactive = hasAnySubscription && !activeSubscription;
  const maxServices = activeSubscription
    ? activeSubscription.plan.maxServices
    : null;
  const remainingServices =
    maxServices !== null ? Math.max(0, maxServices - usedServices) : null;
  const isOverLimit = maxServices !== null && usedServices > maxServices;
  const atLimit = maxServices !== null && usedServices >= maxServices;

  let restrictionReason: string | null = null;
  if (!provider.isActive) {
    restrictionReason = "Your provider account is suspended.";
  } else if (isExpiredOrInactive) {
    restrictionReason =
      latestSubscription && latestSubscription.startsAt > now
        ? `Your ${latestSubscription.plan.name} plan starts on ${latestSubscription.startsAt.toISOString().slice(0, 10)}.`
        : "Your subscription has expired or is inactive. Please renew a plan to create or publish services.";
  } else if (atLimit) {
    restrictionReason =
      "You have reached your service limit for your current plan.";
  } else if (!provider.isVerifiedProvider) {
    restrictionReason =
      "Complete KYC verification in Profile & Settings before publishing services. You may save drafts meanwhile.";
  }

  return {
    isActive: provider.isActive,
    isVerifiedProvider: provider.isVerifiedProvider,
    hasAnySubscription,
    isExpiredOrInactive,
    usedServices,
    maxServices,
    remainingServices,
    isOverLimit,
    atLimit,
    canCreateDraft: provider.isActive && !isExpiredOrInactive && !atLimit,
    canPublish:
      provider.isActive &&
      provider.isVerifiedProvider &&
      !isExpiredOrInactive &&
      !atLimit,
    restrictionReason,
    activeSubscription: activeSubscription
      ? {
          id: activeSubscription.id,
          status: activeSubscription.status,
          startsAt: activeSubscription.startsAt,
          endsAt: activeSubscription.endsAt,
          plan: {
            id: activeSubscription.plan.id,
            name: activeSubscription.plan.name,
            price: Number(activeSubscription.plan.price),
            maxServices: activeSubscription.plan.maxServices,
            durationDays: activeSubscription.plan.durationDays,
          },
        }
      : null,
    latestSubscription: latestSubscription
      ? {
          id: latestSubscription.id,
          status: latestSubscription.status,
          startsAt: latestSubscription.startsAt,
          endsAt: latestSubscription.endsAt,
          planName: latestSubscription.plan.name,
          maxServices: latestSubscription.plan.maxServices,
        }
      : null,
  };
}

export async function assertProviderServiceEntitlement(
  tx: Prisma.TransactionClient,
  providerId: string,
  opts: { isPublishing: boolean; alreadyCounted: boolean }
) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`provider_services:${providerId}`}))`;

  const summary = await getProviderEntitlementSummary(tx, providerId);

  if (!summary.isActive) {
    throw new EntitlementError(
      403,
      "ACCOUNT_SUSPENDED",
      "Your provider account is suspended and cannot create or publish services."
    );
  }

  if (opts.isPublishing && !summary.isVerifiedProvider) {
    throw new EntitlementError(
      403,
      "VERIFICATION_REQUIRED",
      "Verification required before publishing services. Save as a draft until your KYC verification is approved."
    );
  }

  if (summary.isExpiredOrInactive) {
    throw new EntitlementError(
      403,
      "SUBSCRIPTION_INACTIVE",
      summary.restrictionReason ||
        "Your subscription has expired or is not active. Please renew to create or publish services."
    );
  }

  if (summary.maxServices !== null) {
    const wouldExceed = opts.alreadyCounted
      ? summary.usedServices > summary.maxServices
      : summary.usedServices >= summary.maxServices;
    if (wouldExceed) {
      throw new EntitlementError(
        403,
        "SERVICE_LIMIT_REACHED",
        "You have reached your service limit for your current plan."
      );
    }
  }

  return summary;
}
