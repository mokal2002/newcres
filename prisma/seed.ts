import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { migrateWordPressDemo } from "./migrate-wp";

const prisma = new PrismaClient();

async function main() {
  console.info("[Seed] Creating default Admin, Provider, and Customer accounts...");

  const adminHash = await bcrypt.hash("Admin123!", 12);
  const providerHash = await bcrypt.hash("Provider123!", 12);
  const customerHash = await bcrypt.hash("Customer123!", 12);
  const staffHash = await bcrypt.hash("Staff123!", 12);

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

  const demoProvider = await prisma.user.upsert({
    where: { email: "provider@truelysell.local" },
    create: {
      email: "provider@truelysell.local",
      passwordHash: providerHash,
      name: "Crescent Demo Provider",
      firstName: "Crescent",
      lastName: "Provider",
      businessName: "Crescent Verified Pros",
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

  const staffUser = await prisma.user.upsert({
    where: { email: "staff@crescent.local" },
    create: {
      email: "staff@crescent.local",
      passwordHash: staffHash,
      name: "Sam Technician",
      firstName: "Sam",
      lastName: "Technician",
      role: "STAFF",
      employerId: demoProvider.id,
      emailVerified: new Date(),
    },
    update: {},
  });

  const existingStaff = await prisma.staffMember.findFirst({
    where: { userId: staffUser.id },
  });
  if (!existingStaff) {
    await prisma.staffMember.create({
      data: {
        providerId: demoProvider.id,
        userId: staffUser.id,
        name: "Sam Technician",
        email: "staff@crescent.local",
        role: "Senior Technician",
      },
    });
  }

  await migrateWordPressDemo("demo-main");
  console.info("[Seed] Done!");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[Seed] Error:", err);
    process.exit(1);
  });
