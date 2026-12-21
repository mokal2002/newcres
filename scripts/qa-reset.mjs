import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const qaUsers = await prisma.user.findMany({
    where: { email: { endsWith: "@qa.crescent.local" } },
    select: { id: true },
  });
  const ids = qaUsers.map((u) => u.id);

  if (ids.length > 0) {
    await prisma.auditLog.deleteMany({ where: { adminId: { in: ids } } });
    await prisma.walletLedger.deleteMany({ where: { userId: { in: ids } } });
    await prisma.refundRequest.deleteMany({ where: { userId: { in: ids } } });
    await prisma.verificationRequest.deleteMany({ where: { userId: { in: ids } } });
    await prisma.accountDeletionRequest.deleteMany({ where: { userId: { in: ids } } });
    await prisma.booking.deleteMany({
      where: { OR: [{ customerId: { in: ids } }, { providerId: { in: ids } }] },
    });
    await prisma.service.deleteMany({ where: { providerId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }

  await prisma.category.deleteMany({ where: { slug: "qa-home-services" } });
  await prisma.coupon.deleteMany({ where: { code: { startsWith: "QA_" } } });
  console.log(JSON.stringify({ ok: true, cleanedUsers: ids.length }));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
