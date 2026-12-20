import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { migrateWordPressDemo } from "./migrate-wp";

const prisma = new PrismaClient();

async function main() {
  console.info("[Seed] Creating default Admin, Provider, and Customer accounts...");

  const adminHash = await bcrypt.hash("Admin123!", 12);
  const providerHash = await bcrypt.hash("Provider123!", 12);
  const customerHash = await bcrypt.hash("Customer123!", 12);

  await prisma.user.upsert({
    where: { email: "admin@truelysell.local" },
    create: {
      email: "admin@truelysell.local",
      passwordHash: adminHash,
      name: "Platform Admin",
      firstName: "Platform",
      lastName: "Admin",
      role: "ADMIN",
      isVerifiedProvider: true,
      emailVerified: new Date(),
    },
    update: {},
  });

  await prisma.user.upsert({
    where: { email: "provider@truelysell.local" },
    create: {
      email: "provider@truelysell.local",
      passwordHash: providerHash,
      name: "TruelySell Demo Provider",
      firstName: "TruelySell",
      lastName: "Provider",
      businessName: "TruelySell Verified Pros",
      role: "PROVIDER",
      city: "Los Angeles",
      country: "United States",
      isVerifiedProvider: true,
      emailVerified: new Date(),
    },
    update: {},
  });

  await prisma.user.upsert({
    where: { email: "customer@truelysell.local" },
    create: {
      email: "customer@truelysell.local",
      passwordHash: customerHash,
      name: "Alex Customer",
      firstName: "Alex",
      lastName: "Customer",
      role: "CUSTOMER",
      city: "New York",
      country: "United States",
      emailVerified: new Date(),
    },
    update: {},
  });

  await migrateWordPressDemo("demo-main");
  console.info("[Seed] Done!");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[Seed] Error:", err);
    process.exit(1);
  });
