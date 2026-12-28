#!/usr/bin/env node
import { PrismaClient } from "@prisma/client";

const email = process.argv[2]?.trim().toLowerCase();
const reason = process.argv.slice(3).join(" ").trim() || "Break-glass CLI 2FA recovery";

if (!email) {
  console.error("Usage: node scripts/reset-admin-2fa.mjs <admin-email> [audit-reason]");
  process.exit(1);
}

const prisma = new PrismaClient();

async function main() {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, role: true, totpEnabled: true },
  });

  if (!user) {
    throw new Error(`No user found for email ${email}`);
  }
  if (user.role !== "ADMIN" && user.role !== "SUPER_ADMIN") {
    throw new Error(`User ${email} has role ${user.role}; only ADMIN/SUPER_ADMIN supported.`);
  }

  const revokedSessions = await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        totpEnabled: false,
        totpSecretEncrypted: null,
        totpEnrolledAt: null,
        totpLastUsedStep: null,
      },
    });
    await tx.userRecoveryCode.deleteMany({ where: { userId: user.id } });
    const revoked = await tx.session.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: "BREAK_GLASS_TOTP_RESET" },
    });
    await tx.auditLog.create({
      data: {
        adminId: user.id,
        action: "BREAK_GLASS_TOTP_RESET",
        entityType: "User",
        entityId: user.id,
        newValues: { reason, revokedSessions: revoked.count },
      },
    });
    return revoked.count;
  });

  console.log(
    `[OK] Reset 2FA for ${user.email} (${user.role}). Revoked ${revokedSessions} active session(s) and recorded AuditLog.`
  );
}

main()
  .catch((err) => {
    console.error("[ERROR]", err.message || err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
