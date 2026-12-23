import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const prisma = new PrismaClient();

function getQaPassword() {
  let pw = process.env.QA_SEED_PASSWORD;
  if (!pw && fs.existsSync(".env")) {
    const m = fs.readFileSync(".env", "utf8").match(/^QA_SEED_PASSWORD="?([^"\r\n]+)"?/m);
    if (m) pw = m[1];
  }
  if (!pw || pw.length < 8) {
    throw new Error(
      "QA_SEED_PASSWORD environment variable (min 8 chars) is required. Set it in .env or shell before running qa-seed.mjs."
    );
  }
  return pw;
}

async function main() {
  const qaPassword = getQaPassword();
  const passwordHash = await bcrypt.hash(qaPassword, 12);

  // 1. Bootstrap Super Admin safely using scripts/bootstrap-super-admin.mjs if not already present
  const existingSa = await prisma.user.findUnique({
    where: { email: "qa-superadmin@crescent.local" },
  });
  if (!existingSa) {
    execFileSync(
      "node",
      ["scripts/bootstrap-super-admin.mjs", "qa-superadmin@crescent.local", qaPassword, "--force"],
      { stdio: "inherit" }
    );
  } else {
    await prisma.user.update({
      where: { id: existingSa.id },
      data: { role: "SUPER_ADMIN", isActive: true, passwordHash, name: "QA Super Admin" },
    });
  }

  // 2. Admin
  const admin = await prisma.user.upsert({
    where: { email: "qa-admin@crescent.local" },
    update: { isActive: true, role: "ADMIN", passwordHash },
    create: {
      email: "qa-admin@crescent.local",
      passwordHash,
      name: "QA Admin",
      firstName: "QA",
      lastName: "Admin",
      role: "ADMIN",
      isActive: true,
      emailVerified: new Date(),
    },
  });

  // 3. Provider A & Provider B
  const providerA = await prisma.user.upsert({
    where: { email: "qa-provider-a@crescent.local" },
    update: {
      isActive: true,
      role: "PROVIDER",
      isVerifiedProvider: true,
      servicePinCodes: ["400001", "400002"],
      passwordHash,
    },
    create: {
      email: "qa-provider-a@crescent.local",
      passwordHash,
      name: "Provider A Owner",
      firstName: "Provider",
      lastName: "A",
      businessName: "Crescent Pro Mumbai",
      city: "Mumbai",
      country: "India",
      address: "Fort, Mumbai",
      phone: "+91 9800000001",
      role: "PROVIDER",
      isVerifiedProvider: true,
      isActive: true,
      servicePinCodes: ["400001", "400002"],
      emailVerified: new Date(),
    },
  });

  const providerB = await prisma.user.upsert({
    where: { email: "qa-provider-b@crescent.local" },
    update: {
      isActive: true,
      role: "PROVIDER",
      isVerifiedProvider: true,
      servicePinCodes: ["110001", "110002"],
      passwordHash,
    },
    create: {
      email: "qa-provider-b@crescent.local",
      passwordHash,
      name: "Provider B Owner",
      firstName: "Provider",
      lastName: "B",
      businessName: "Crescent Pro Delhi",
      city: "New Delhi",
      country: "India",
      address: "Connaught Place, New Delhi",
      phone: "+91 9800000002",
      role: "PROVIDER",
      isVerifiedProvider: true,
      isActive: true,
      servicePinCodes: ["110001", "110002"],
      emailVerified: new Date(),
    },
  });

  // 4. Staff (A1, A2 under Provider A; B1, B2 under Provider B)
  async function upsertStaff(email, name, roleTitle, providerId) {
    const u = await prisma.user.upsert({
      where: { email },
      update: { isActive: true, role: "STAFF", employerId: providerId, passwordHash, name },
      create: {
        email,
        passwordHash,
        name,
        firstName: name.split(" ")[0],
        lastName: name.split(" ").slice(1).join(" "),
        role: "STAFF",
        employerId: providerId,
        isActive: true,
        emailVerified: new Date(),
      },
    });
    const existingMember = await prisma.staffMember.findFirst({ where: { email } });
    if (existingMember) {
      return prisma.staffMember.update({
        where: { id: existingMember.id },
        data: { providerId, userId: u.id, isActive: true, name, role: roleTitle },
      });
    }
    return prisma.staffMember.create({
      data: { email, name, role: roleTitle, userId: u.id, providerId, isActive: true },
    });
  }

  const staffA1 = await upsertStaff("qa-staff-a1@crescent.local", "Staff A1", "Cleaning Specialist", providerA.id);
  const staffA2 = await upsertStaff("qa-staff-a2@crescent.local", "Staff A2", "Deep Clean Tech", providerA.id);
  const staffB1 = await upsertStaff("qa-staff-b1@crescent.local", "Staff B1", "Appliance Technician", providerB.id);
  const staffB2 = await upsertStaff("qa-staff-b2@crescent.local", "Staff B2", "Electrical Engineer", providerB.id);

  // 5. Customers (1, 2, 3)
  const customers = [];
  for (let i = 1; i <= 3; i++) {
    customers.push(
      await prisma.user.upsert({
        where: { email: `qa-customer-${i}@crescent.local` },
        update: { isActive: true, role: "CUSTOMER", passwordHash },
        create: {
          email: `qa-customer-${i}@crescent.local`,
          passwordHash,
          name: `QA Customer ${i}`,
          firstName: "QA",
          lastName: `Customer ${i}`,
          city: i === 2 ? "New Delhi" : "Mumbai",
          country: "India",
          role: "CUSTOMER",
          isActive: true,
          emailVerified: new Date(),
        },
      })
    );
  }

  // 6. Categories
  const categorySpecs = [
    { name: "Home Cleaning", slug: "cleaning", sortOrder: 1, description: "Home & deep cleaning services" },
    { name: "Appliance Repair", slug: "appliance", sortOrder: 2, description: "AC, fridge, RO & appliance repair" },
    { name: "Plumbing", slug: "plumbing", sortOrder: 3, description: "Pipe leaks, fittings & bathroom plumbing" },
    { name: "Electrical Services", slug: "electrical", sortOrder: 4, description: "Wiring, switches & appliance installation" },
  ];
  const categories = {};
  for (const c of categorySpecs) {
    categories[c.slug] = await prisma.category.upsert({
      where: { slug: c.slug },
      update: { name: c.name, sortOrder: c.sortOrder, isActive: true },
      create: { ...c, isActive: true, featured: true },
    });
  }

  // 7. Provider A Services (2) & Provider B Services (2)
  const svcA1 = await prisma.service.upsert({
    where: { slug: "qa-deep-clean-service" },
    update: {
      providerId: providerA.id,
      status: "PUBLISHED",
      price: 1200,
      inheritProviderPinCodes: true,
      servicePinCodes: ["400001"],
    },
    create: {
      title: "QA Deep Clean Service",
      slug: "qa-deep-clean-service",
      description: "Complete deep cleaning for kitchens, bathrooms, bedrooms, and living areas in Mumbai.",
      price: 1200,
      durationMinutes: 90,
      status: "PUBLISHED",
      instantBooking: false,
      featured: true,
      city: "Mumbai",
      country: "India",
      address: "Fort, Mumbai",
      categoryId: categories["cleaning"].id,
      providerId: providerA.id,
      inheritProviderPinCodes: true,
      servicePinCodes: ["400001"],
    },
  });

  const svcA2 = await prisma.service.upsert({
    where: { slug: "qa-plumbing-check-mumbai" },
    update: {
      providerId: providerA.id,
      status: "PUBLISHED",
      price: 599,
      inheritProviderPinCodes: false,
      servicePinCodes: ["400001"],
    },
    create: {
      title: "Leak & Tap Plumbing Repair (400001)",
      slug: "qa-plumbing-check-mumbai",
      description: "Fast tap, pipe leak, and drainage inspection restricted to Mumbai 400001.",
      price: 599,
      durationMinutes: 60,
      status: "PUBLISHED",
      instantBooking: true,
      city: "Mumbai",
      country: "India",
      address: "Nariman Point, Mumbai",
      categoryId: categories["plumbing"].id,
      providerId: providerA.id,
      inheritProviderPinCodes: false,
      servicePinCodes: ["400001"],
    },
  });

  const svcB1 = await prisma.service.upsert({
    where: { slug: "qa-appliance-repair-delhi" },
    update: {
      providerId: providerB.id,
      status: "PUBLISHED",
      price: 799,
      inheritProviderPinCodes: true,
      servicePinCodes: ["110001"],
    },
    create: {
      title: "AC & Appliance Repair (Delhi)",
      slug: "qa-appliance-repair-delhi",
      description: "Certified AC, washing machine, and refrigerator diagnostics in New Delhi.",
      price: 799,
      durationMinutes: 60,
      status: "PUBLISHED",
      instantBooking: false,
      featured: true,
      city: "New Delhi",
      country: "India",
      address: "Connaught Place, New Delhi",
      categoryId: categories["appliance"].id,
      providerId: providerB.id,
      inheritProviderPinCodes: true,
      servicePinCodes: ["110001"],
    },
  });

  const svcB2 = await prisma.service.upsert({
    where: { slug: "qa-electrical-wiring-delhi" },
    update: {
      providerId: providerB.id,
      status: "PUBLISHED",
      price: 650,
      inheritProviderPinCodes: true,
      servicePinCodes: ["110002"],
    },
    create: {
      title: "Home Electrical & Switchboard Upgrade",
      slug: "qa-electrical-wiring-delhi",
      description: "MCB box check, socket replacement, and lighting installation in Central Delhi.",
      price: 650,
      durationMinutes: 60,
      status: "PUBLISHED",
      instantBooking: true,
      city: "New Delhi",
      country: "India",
      address: "Daryaganj, New Delhi",
      categoryId: categories["electrical"].id,
      providerId: providerB.id,
      inheritProviderPinCodes: true,
      servicePinCodes: ["110002"],
    },
  });

  // 8. Seed 8 canonical booking scenarios (only if none of these seed booking numbers exist)
  const existingSeedCount = await prisma.booking.count({
    where: { bookingNumber: { startsWith: "CR-SEED-" } },
  });

  let bookingsCreated = 0;
  if (existingSeedCount === 0) {
    const baseDay = Date.now() + 7 * 86_400_000;
    const scenarioDefs = [
      {
        num: "CR-SEED-01",
        service: svcA1,
        customer: customers[0],
        provider: providerA,
        staffId: null,
        status: "PENDING",
        paymentStatus: "UNPAID",
        staffAssignmentStatus: "NONE",
        pin: "400001",
        slot: "09:00 AM",
        dayOffset: 1,
      },
      {
        num: "CR-SEED-02",
        service: svcB1,
        customer: customers[1],
        provider: providerB,
        staffId: null,
        status: "PENDING",
        paymentStatus: "UNPAID",
        staffAssignmentStatus: "NONE",
        pin: "110001",
        slot: "10:30 AM",
        dayOffset: 2,
      },
      {
        num: "CR-SEED-03",
        service: svcA1,
        customer: customers[0],
        provider: providerA,
        staffId: staffA1.id,
        status: "PAY_TO_CONFIRM",
        paymentStatus: "UNPAID",
        staffAssignmentStatus: "PENDING",
        pin: "400001",
        slot: "12:00 PM",
        dayOffset: 3,
      },
      {
        num: "CR-SEED-04",
        service: svcB1,
        customer: customers[1],
        provider: providerB,
        staffId: null,
        status: "PAY_TO_CONFIRM",
        paymentStatus: "UNPAID",
        staffAssignmentStatus: "OFFERED",
        pin: "110001",
        slot: "02:00 PM",
        dayOffset: 4,
      },
      {
        num: "CR-SEED-05",
        service: svcA2,
        customer: customers[2],
        provider: providerA,
        staffId: staffA2.id,
        status: "CONFIRMED",
        paymentStatus: "PAID",
        staffAssignmentStatus: "ACCEPTED",
        pin: "400001",
        slot: "03:30 PM",
        dayOffset: 5,
      },
      {
        num: "CR-SEED-06",
        service: svcA1,
        customer: customers[0],
        provider: providerA,
        staffId: null,
        status: "PAY_TO_CONFIRM",
        paymentStatus: "PAID",
        staffAssignmentStatus: "REJECTED",
        rejectionReason: "Staff unavailable on selected time slot",
        pin: "400002",
        slot: "05:00 PM",
        dayOffset: 6,
      },
      {
        num: "CR-SEED-07",
        service: svcB2,
        customer: customers[1],
        provider: providerB,
        staffId: staffB1.id,
        status: "COMPLETED",
        paymentStatus: "PAID",
        staffAssignmentStatus: "ACCEPTED",
        pin: "110002",
        slot: "09:00 AM",
        dayOffset: -2,
      },
      {
        num: "CR-SEED-08",
        service: svcA2,
        customer: customers[2],
        provider: providerA,
        staffId: null,
        status: "CANCELLED",
        paymentStatus: "UNPAID",
        staffAssignmentStatus: "NONE",
        cancelReason: "Customer rescheduled travel plans",
        pin: "400001",
        slot: "10:30 AM",
        dayOffset: 8,
      },
    ];

    for (const sc of scenarioDefs) {
      const price = Number(sc.service.price);
      const fee = Number((price * 0.1).toFixed(2));
      const net = Number((price - fee).toFixed(2));
      const start = new Date(baseDay + sc.dayOffset * 86_400_000);
      const created = await prisma.booking.create({
        data: {
          bookingNumber: sc.num,
          serviceId: sc.service.id,
          customerId: sc.customer.id,
          providerId: sc.provider.id,
          staffId: sc.staffId,
          status: sc.status,
          paymentStatus: sc.paymentStatus,
          staffAssignmentStatus: sc.staffAssignmentStatus,
          staffRejectionReason: "rejectionReason" in sc ? sc.rejectionReason : null,
          cancellationReason: "cancelReason" in sc ? sc.cancelReason : null,
          servicePinCode: sc.pin,
          serviceAddress: sc.provider.id === providerA.id ? "Fort, Mumbai" : "Connaught Place, New Delhi",
          startDate: start,
          endDate: new Date(start.getTime() + 60 * 60_000),
          timeSlot: sc.slot,
          totalPrice: price,
          platformFee: fee,
          providerEarnings: net,
          statusHistory: [
            { status: sc.status, staffAssignmentStatus: sc.staffAssignmentStatus, actorRole: "SYSTEM", note: "Seeded QA scenario", at: new Date().toISOString() },
          ],
        },
      });
      bookingsCreated += 1;

      if (sc.paymentStatus === "PAID") {
        await prisma.payment.create({
          data: {
            bookingId: created.id,
            userId: sc.customer.id,
            gateway: "sandbox",
            amount: price,
            currency: "INR",
            status: "PAID",
            method: "SANDBOX",
          },
        });
        await prisma.commission.create({
          data: {
            bookingId: created.id,
            providerId: sc.provider.id,
            grossAmount: price,
            rate: 10,
            feeAmount: fee,
            netAmount: net,
            status: "UNPAID",
          },
        });
      }
    }

    // Seed clean initial notifications
    await prisma.notification.createMany({
      data: [
        { userId: providerA.id, title: "New Booking CR-SEED-01", body: "Customer 1 requested Full Home Deep Cleaning.", type: "BOOKING", link: "/dashboard?tab=bookings" },
        { userId: providerB.id, title: "New Booking CR-SEED-02", body: "Customer 2 requested AC & Appliance Repair (Delhi).", type: "BOOKING", link: "/dashboard?tab=bookings" },
        { userId: staffA1.userId, title: "Job Assigned: CR-SEED-03", body: "QA Deep Clean Service awaiting your acceptance.", type: "BOOKING", link: "/dashboard?tab=bookings" },
        { userId: staffB1.userId, title: "Job Offer Available: CR-SEED-04", body: "AC & Appliance Repair (Delhi) is open to claim.", type: "BOOKING", link: "/dashboard?tab=bookings" },
        { userId: staffB2.userId, title: "Job Offer Available: CR-SEED-04", body: "AC & Appliance Repair (Delhi) is open to claim.", type: "BOOKING", link: "/dashboard?tab=bookings" },
      ],
    });
  }

  console.log(
    JSON.stringify({
      ok: true,
      superAdmin: 1,
      admin: admin.email,
      providers: [providerA.email, providerB.email],
      staff: [staffA1.email, staffA2.email, staffB1.email, staffB2.email],
      customers: customers.map((c) => c.email),
      categories: Object.keys(categories).length,
      services: 4,
      bookingsCreated,
    })
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
