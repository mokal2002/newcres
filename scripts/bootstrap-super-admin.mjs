import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const args = process.argv.slice(2).filter((a) => a !== "--force");
  const allowAdditional =
    process.argv.includes("--force") || process.env.BOOTSTRAP_ALLOW_ADDITIONAL === "true";

  const email = (process.env.SUPER_ADMIN_EMAIL || args[0] || "").toLowerCase().trim();
  const password = process.env.SUPER_ADMIN_PASSWORD || args[1] || "";
  const name = process.env.SUPER_ADMIN_NAME || "Crescent Super Admin";

  if (!email) {
    console.error("Usage: node scripts/bootstrap-super-admin.mjs <email> [password] [--force]");
    console.error("Or set SUPER_ADMIN_EMAIL (and SUPER_ADMIN_PASSWORD if creating a new user).");
    process.exit(1);
  }

  const existingSuperAdmins = await prisma.user.count({
    where: { role: "SUPER_ADMIN", isActive: true },
  });

  if (existingSuperAdmins > 0 && !allowAdditional) {
    console.error(
      `Refusing bootstrap: ${existingSuperAdmins} active SUPER_ADMIN account(s) already exist. Pass --force or BOOTSTRAP_ALLOW_ADDITIONAL=true to override.`
    );
    process.exit(1);
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    if (existing.role === "SUPER_ADMIN" && existing.isActive) {
      console.log("User is already an active SUPER_ADMIN:", {
        id: existing.id,
        email: existing.email,
        role: existing.role,
      });
      return;
    }
    const updated = await prisma.user.update({
      where: { id: existing.id },
      data: { role: "SUPER_ADMIN", isActive: true },
      select: { id: true, email: true, role: true },
    });
    console.log("Promoted existing user to SUPER_ADMIN:", updated);
    return;
  }

  if (!password || password.length < 10) {
    console.error("Creating a new SUPER_ADMIN requires a password of at least 10 characters.");
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const created = await prisma.user.create({
    data: {
      email,
      passwordHash,
      name,
      firstName: name.split(" ")[0] || "Super",
      lastName: name.split(" ").slice(1).join(" ") || "Admin",
      role: "SUPER_ADMIN",
      isActive: true,
      emailVerified: new Date(),
    },
    select: { id: true, email: true, role: true },
  });
  console.log("Created bootstrap SUPER_ADMIN:", created);
}

main()
  .catch((err) => {
    console.error("Bootstrap error:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
