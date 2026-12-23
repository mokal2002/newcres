import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const QA_EMAILS = [
  "qa-superadmin@crescent.local",
  "qa-admin@crescent.local",
  "qa-provider-a@crescent.local",
  "qa-provider-b@crescent.local",
  "qa-staff-a1@crescent.local",
  "qa-staff-a2@crescent.local",
  "qa-staff-b1@crescent.local",
  "qa-staff-b2@crescent.local",
  "qa-customer-1@crescent.local",
  "qa-customer-2@crescent.local",
  "qa-customer-3@crescent.local",
];

async function main() {
  const qaUsers = await prisma.user.findMany({
    where: {
      OR: [
        { email: { in: QA_EMAILS } },
        { email: { startsWith: "qa-", endsWith: "@crescent.local" } },
      ],
    },
    select: { id: true },
  });
  const ids = qaUsers.map((u) => u.id);

  if (ids.length > 0) {
    await prisma.auditLog.deleteMany({ where: { adminId: { in: ids } } });
    await prisma.walletLedger.deleteMany({ where: { userId: { in: ids } } });
    await prisma.refundRequest.deleteMany({ where: { userId: { in: ids } } });
    await prisma.verificationRequest.deleteMany({ where: { userId: { in: ids } } });
    await prisma.accountDeletionRequest.deleteMany({ where: { userId: { in: ids } } });
    await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
    await prisma.booking.deleteMany({
      where: { OR: [{ customerId: { in: ids } }, { providerId: { in: ids } }] },
    });
    await prisma.staffMember.deleteMany({ where: { providerId: { in: ids } } });
    await prisma.service.deleteMany({ where: { providerId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }

  await prisma.coupon.deleteMany({ where: { code: { startsWith: "QA_" } } });
  console.log(JSON.stringify({ ok: true, cleanedUsers: ids.length }));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
