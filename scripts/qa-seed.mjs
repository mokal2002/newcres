import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const passwordHash = await bcrypt.hash("QaPass123!", 10);

  // 1 Super Admin account
  const superAdmin = await prisma.user.upsert({
    where: { email: "qa-superadmin-1@qa.crescent.local" },
    update: { isActive: true, role: "SUPER_ADMIN" },
    create: {
      email: "qa-superadmin-1@qa.crescent.local",
      passwordHash,
      name: "QA Super Admin 1",
      role: "SUPER_ADMIN",
      isActive: true,
    },
  });

  // 2 Admin accounts
  const admins = [];
  for (let i = 1; i <= 2; i++) {
    admins.push(
      await prisma.user.upsert({
        where: { email: `qa-admin-${i}@qa.crescent.local` },
        update: { isActive: true, role: "ADMIN" },
        create: {
          email: `qa-admin-${i}@qa.crescent.local`,
          passwordHash,
          name: `QA Admin ${i}`,
          role: "ADMIN",
          isActive: true,
        },
      })
    );
  }

  // 5 Provider accounts
  const providers = [];
  for (let i = 1; i <= 5; i++) {
    providers.push(
      await prisma.user.upsert({
        where: { email: `qa-provider-${i}@qa.crescent.local` },
        update: { isActive: true, role: "PROVIDER", isVerifiedProvider: i <= 3, servicePinCodes: [] },
        create: {
          email: `qa-provider-${i}@qa.crescent.local`,
          passwordHash,
          name: `QA Provider ${i}`,
          businessName: `QA Pro Studio ${i}`,
          city: "London",
          country: "UK",
          role: "PROVIDER",
          isVerifiedProvider: i <= 3,
          isActive: true,
        },
      })
    );
  }

  // 3 Staff accounts linked to Provider 1
  for (let i = 1; i <= 3; i++) {
    const staffUser = await prisma.user.upsert({
      where: { email: `qa-staff-${i}@qa.crescent.local` },
      update: { isActive: true, role: "STAFF", employerId: providers[0].id },
      create: {
        email: `qa-staff-${i}@qa.crescent.local`,
        passwordHash,
        name: `QA Staff ${i}`,
        role: "STAFF",
        employerId: providers[0].id,
        isActive: true,
      },
    });
    const existingMember = await prisma.staffMember.findFirst({
      where: { email: staffUser.email },
    });
    if (!existingMember) {
      await prisma.staffMember.create({
        data: {
          name: staffUser.name,
          email: staffUser.email,
          role: "QA Technician",
          userId: staffUser.id,
          providerId: providers[0].id,
        },
      });
    }
  }

  // 10 Customer accounts
  const customers = [];
  for (let i = 1; i <= 10; i++) {
    customers.push(
      await prisma.user.upsert({
        where: { email: `qa-customer-${i}@qa.crescent.local` },
        update: { isActive: true, role: "CUSTOMER" },
        create: {
          email: `qa-customer-${i}@qa.crescent.local`,
          passwordHash,
          name: `QA Customer ${i}`,
          city: "London",
          country: "UK",
          role: "CUSTOMER",
          isActive: true,
        },
      })
    );
  }

  // Ensure a QA category & QA services exist
  const qaCat = await prisma.category.upsert({
    where: { slug: "qa-home-services" },
    update: { isActive: true },
    create: {
      name: "QA Home Services",
      slug: "qa-home-services",
      description: "Isolated QA category for automated verification",
      isActive: true,
    },
  });

  const qaService = await prisma.service.upsert({
    where: { slug: "qa-deep-clean-service" },
    update: { status: "PUBLISHED", price: 120 },
    create: {
      title: "QA Deep Clean Service",
      slug: "qa-deep-clean-service",
      description: "Synthetic QA service for end-to-end booking and concurrency validation.",
      price: 120,
      durationMinutes: 60,
      status: "PUBLISHED",
      instantBooking: false,
      city: "London",
      country: "UK",
      categoryId: qaCat.id,
      providerId: providers[0].id,
    },
  });

  console.log(
    JSON.stringify({
      ok: true,
      admins: admins.length,
      providers: providers.length,
      staff: 3,
      customers: customers.length,
      qaCategoryId: qaCat.id,
      qaServiceId: qaService.id,
    })
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
