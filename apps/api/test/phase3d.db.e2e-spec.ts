import "reflect-metadata";
import cookieParser from "cookie-parser";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { AuthModule } from "../src/auth/auth.module";
import { PRISMA_CLIENT } from "../src/auth/auth.service";

const TEST_DB_URL = process.env.AUTH_TEST_DATABASE_URL;
const describeIfDb = TEST_DB_URL ? describe : describe.skip;
const ORIGIN = "http://localhost:3000";

function extractCookie(res: request.Response): string {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const found = list.find((c) => c.startsWith("crescent_session="));
  return found ? found.split(";")[0] : "";
}

function futureDateStr(daysAhead: number): string {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

describeIfDb("Phase 3D Bookings — Real PostgreSQL (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;

  async function cleanPhase3dRows() {
    await prisma.notificationOutbox.deleteMany({
      where: { recipient: { email: { startsWith: "p3d-" } } },
    });
    await prisma.notification.deleteMany({
      where: { user: { email: { startsWith: "p3d-" } } },
    });
    await prisma.commission.deleteMany({
      where: { provider: { email: { startsWith: "p3d-" } } },
    });
    await prisma.booking.deleteMany({
      where: {
        OR: [
          { customer: { email: { startsWith: "p3d-" } } },
          { provider: { email: { startsWith: "p3d-" } } },
        ],
      },
    });
    await prisma.customerAddress.deleteMany({
      where: { user: { email: { startsWith: "p3d-" } } },
    });
    await prisma.staffMember.deleteMany({
      where: { provider: { email: { startsWith: "p3d-" } } },
    });
    await prisma.service.deleteMany({
      where: { provider: { email: { startsWith: "p3d-" } } },
    });
    await prisma.category.deleteMany({
      where: { slug: { startsWith: "p3d-" } },
    });
    await prisma.user.deleteMany({
      where: { email: { startsWith: "p3d-" } },
    });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB_URL;
    process.env.AUTH_SECRET =
      process.env.AUTH_SECRET || "test-crescent-auth-secret-at-least-32-chars!!";
    process.env.TRUST_PROXY_HEADERS = "true";

    prisma = new PrismaClient({
      datasources: { db: { url: TEST_DB_URL } },
    });
    await prisma.$connect();
    await cleanPhase3dRows();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, AuthModule],
    })
      .overrideProvider(PRISMA_CLIENT)
      .useValue(prisma)
      .compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix("api/v1");
    await app.init();
  });

  afterAll(async () => {
    if (prisma) {
      await cleanPhase3dRows();
      await prisma.$disconnect();
    }
    if (app) {
      await app.close();
    }
  });

  async function registerAndLogin(
    prefix: string,
    role: "CUSTOMER" | "PROVIDER" = "CUSTOMER"
  ) {
    const email = `p3d-${prefix}-${Date.now()}@crescent.local`;
    const password = "StrongPassword123!";
    const reg = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", ORIGIN)
      .send({
        firstName: "Test",
        lastName: prefix,
        email,
        password,
        role,
        businessName: role === "PROVIDER" ? `Biz ${prefix}` : undefined,
      });
    expect(reg.status).toBe(201);
    const cookie = extractCookie(reg);
    return {
      user: reg.body.user as { id: string; email: string },
      cookie,
      password,
    };
  }

  it("handles customer booking creation, snapshots, validation, provider lifecycle, and commission", async () => {
    const cust1 = await registerAndLogin("cust1", "CUSTOMER");
    const cust2 = await registerAndLogin("cust2", "CUSTOMER");
    const provA = await registerAndLogin("provA", "PROVIDER");
    const provB = await registerAndLogin("provB", "PROVIDER");

    await prisma.user.update({
      where: { id: provA.user.id },
      data: { isVerifiedProvider: true, servicePinCodes: ["400001"] },
    });
    await prisma.user.update({
      where: { id: provB.user.id },
      data: { isVerifiedProvider: false },
    });

    const cat = await prisma.category.create({
      data: { name: "P3D Cat", slug: `p3d-cat-${Date.now()}` },
    });
    const fixedSvc = await prisma.service.create({
      data: {
        title: "P3D Fixed Service",
        slug: `p3d-fixed-${Date.now()}`,
        description: "Fixed price service for Phase 3D",
        price: 1000,
        priceType: "FIXED",
        durationMinutes: 60,
        currency: "INR",
        categoryId: cat.id,
        providerId: provA.user.id,
        status: "PUBLISHED",
      },
    });
    const hourlySvc = await prisma.service.create({
      data: {
        title: "P3D Hourly Service",
        slug: `p3d-hourly-${Date.now()}`,
        description: "Hourly service for Phase 3D",
        price: 250,
        priceType: "HOURLY",
        durationMinutes: 60,
        instantBooking: true,
        categoryId: cat.id,
        providerId: provA.user.id,
        status: "PUBLISHED",
      },
    });
    const draftSvc = await prisma.service.create({
      data: {
        title: "P3D Draft",
        slug: `p3d-draft-${Date.now()}`,
        description: "Draft service",
        price: 500,
        categoryId: cat.id,
        providerId: provA.user.id,
        status: "DRAFT",
      },
    });
    const unverifiedSvc = await prisma.service.create({
      data: {
        title: "P3D Unverified",
        slug: `p3d-unver-${Date.now()}`,
        description: "Unverified provider service",
        price: 500,
        categoryId: cat.id,
        providerId: provB.user.id,
        status: "PUBLISHED",
      },
    });

    const addr1 = await prisma.customerAddress.create({
      data: {
        userId: cust1.user.id,
        label: "Home",
        houseNumber: "101",
        street: "MG Road",
        city: "Mumbai",
        state: "MH",
        pinCode: "400001",
      },
    });
    const addr2 = await prisma.customerAddress.create({
      data: {
        userId: cust2.user.id,
        label: "Work",
        houseNumber: "202",
        street: "Link Road",
        city: "Mumbai",
        state: "MH",
        pinCode: "400001",
      },
    });

    const d1 = futureDateStr(10);
    const d2 = futureDateStr(11);

    // Missing Origin -> 403
    await request(app.getHttpServer())
      .post("/api/v1/bookings")
      .set("Cookie", cust1.cookie)
      .send({ serviceId: fixedSvc.id, startDate: d1, timeSlot: "09:00 AM" })
      .expect(403);

    // Unpublished -> 404
    await request(app.getHttpServer())
      .post("/api/v1/bookings")
      .set("Cookie", cust1.cookie)
      .set("Origin", ORIGIN)
      .send({
        serviceId: draftSvc.id,
        startDate: d1,
        timeSlot: "09:00 AM",
        servicePinCode: "400001",
      })
      .expect(404);

    // Self-booking -> 400
    await request(app.getHttpServer())
      .post("/api/v1/bookings")
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .send({
        serviceId: fixedSvc.id,
        startDate: d1,
        timeSlot: "09:00 AM",
        servicePinCode: "400001",
      })
      .expect(400);

    // Unverified provider -> 403
    await request(app.getHttpServer())
      .post("/api/v1/bookings")
      .set("Cookie", cust1.cookie)
      .set("Origin", ORIGIN)
      .send({
        serviceId: unverifiedSvc.id,
        startDate: d1,
        timeSlot: "09:00 AM",
      })
      .expect(403);

    // Invalid PIN -> 400
    await request(app.getHttpServer())
      .post("/api/v1/bookings")
      .set("Cookie", cust1.cookie)
      .set("Origin", ORIGIN)
      .send({
        serviceId: fixedSvc.id,
        startDate: d1,
        timeSlot: "09:00 AM",
        servicePinCode: "110001",
      })
      .expect(400);

    // Foreign saved address -> 404
    await request(app.getHttpServer())
      .post("/api/v1/bookings")
      .set("Cookie", cust1.cookie)
      .set("Origin", ORIGIN)
      .send({
        serviceId: fixedSvc.id,
        startDate: d1,
        timeSlot: "09:00 AM",
        savedAddressId: addr2.id,
      })
      .expect(404);

    // Valid fixed booking with savedAddressId -> 201 + snapshots + outbox
    const fixedRes = await request(app.getHttpServer())
      .post("/api/v1/bookings")
      .set("Cookie", cust1.cookie)
      .set("Origin", ORIGIN)
      .send({
        serviceId: fixedSvc.id,
        startDate: d1,
        timeSlot: "09:00 AM",
        savedAddressId: addr1.id,
      })
      .expect(201);
    const fixedBooking = fixedRes.body.booking;
    expect(fixedBooking.status).toBe("PENDING");
    expect(fixedBooking.paymentStatus).toBe("UNPAID");
    expect(fixedBooking.currency).toBe("INR");
    expect(Number(fixedBooking.totalPrice)).toBe(1000);
    expect(fixedBooking.addressSnapshot.pinCode).toBe("400001");

    const outboxRow = await prisma.notificationOutbox.findUnique({
      where: {
        idempotencyKey: `booking:created:${fixedBooking.id}:provider:${provA.user.id}`,
      },
    });
    expect(outboxRow).toBeTruthy();

    // Valid hourly instantBooking -> 201 PAY_TO_CONFIRM
    const hourlyRes = await request(app.getHttpServer())
      .post("/api/v1/bookings")
      .set("Cookie", cust1.cookie)
      .set("Origin", ORIGIN)
      .send({
        serviceId: hourlySvc.id,
        startDate: d2,
        timeSlot: "10:30 AM",
        bookedHours: 3,
        serviceAddress: "Marine Lines",
        servicePinCode: "400001",
      })
      .expect(201);
    expect(hourlyRes.body.booking.status).toBe("PAY_TO_CONFIRM");
    expect(Number(hourlyRes.body.booking.totalPrice)).toBe(750);

    // Provider listing & pagination + cross-provider denial
    const listProv = await request(app.getHttpServer())
      .get("/api/v1/bookings?scope=provider&page=1&pageSize=1")
      .set("Cookie", provA.cookie)
      .expect(200);
    expect(listProv.body.bookings).toHaveLength(1);
    expect(listProv.body.pagination.total).toBe(2);

    await request(app.getHttpServer())
      .get(`/api/v1/bookings/${fixedBooking.id}`)
      .set("Cookie", provB.cookie)
      .expect(403);

    // Provider approves unpaid booking -> mapped to PAY_TO_CONFIRM
    const approveRes = await request(app.getHttpServer())
      .patch(`/api/v1/bookings/${fixedBooking.id}`)
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .send({ status: "APPROVED" })
      .expect(200);
    expect(approveRes.body.booking.status).toBe("PAY_TO_CONFIRM");

    // Unpaid booking cannot move to COMPLETED -> 409
    await request(app.getHttpServer())
      .patch(`/api/v1/bookings/${fixedBooking.id}`)
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .send({ status: "COMPLETED" })
      .expect(409);

    // Mark PAID via DB (simulating payment verification) -> COMPLETED creates Commission
    await prisma.booking.update({
      where: { id: fixedBooking.id },
      data: { paymentStatus: "PAID" },
    });
    await request(app.getHttpServer())
      .patch(`/api/v1/bookings/${fixedBooking.id}`)
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .send({ status: "COMPLETED" })
      .expect(200);

    const comm = await prisma.commission.findUnique({
      where: { bookingId: fixedBooking.id },
    });
    expect(comm).toBeTruthy();
    expect(Number(comm!.grossAmount)).toBe(1000);
  });

  it("enforces staff visibility, masking, skill/leave checks, concurrency locks, and rescheduling buffer", async () => {
    const cust = await registerAndLogin("conc-cust", "CUSTOMER");
    const provA = await registerAndLogin("conc-provA", "PROVIDER");
    const provB = await registerAndLogin("conc-provB", "PROVIDER");

    await prisma.user.update({
      where: { id: provA.user.id },
      data: {
        isVerifiedProvider: true,
        servicePinCodes: ["400001"],
        bookingBufferMinutes: 30,
      },
    });

    const cat = await prisma.category.create({
      data: { name: "P3D Conc Cat", slug: `p3d-conc-cat-${Date.now()}` },
    });
    const svc1 = await prisma.service.create({
      data: {
        title: "P3D Conc Svc1",
        slug: `p3d-conc-1-${Date.now()}`,
        description: "Concurrency service 1",
        price: 500,
        durationMinutes: 60,
        categoryId: cat.id,
        providerId: provA.user.id,
        status: "PUBLISHED",
      },
    });
    const svc2 = await prisma.service.create({
      data: {
        title: "P3D Conc Svc2",
        slug: `p3d-conc-2-${Date.now()}`,
        description: "Concurrency service 2",
        price: 500,
        durationMinutes: 60,
        categoryId: cat.id,
        providerId: provA.user.id,
        status: "PUBLISHED",
      },
    });

    // Create two staff accounts under provA
    const s1Email = `p3d-s1-${Date.now()}@crescent.local`;
    const s2Email = `p3d-s2-${Date.now()}@crescent.local`;
    const sPass = "StaffPass123!";
    const s1Res = await request(app.getHttpServer())
      .post("/api/v1/staff")
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .send({
        name: "Staff One",
        email: s1Email,
        password: sPass,
        role: "Tech",
      })
      .expect(201);
    const s2Res = await request(app.getHttpServer())
      .post("/api/v1/staff")
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .send({
        name: "Staff Two",
        email: s2Email,
        password: sPass,
        role: "Tech",
      })
      .expect(201);
    const staff1Id = s1Res.body.member.id as string;

    const leaveDate = futureDateStr(22);
    await request(app.getHttpServer())
      .patch("/api/v1/staff")
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .send({
        id: staff1Id,
        serviceIds: [svc1.id],
        leaveDates: [leaveDate],
      })
      .expect(200);

    const s1Login = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: s1Email, password: sPass })
      .expect(200);
    const s2Login = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: s2Email, password: sPass })
      .expect(200);
    const s1Cookie = extractCookie(s1Login);
    const s2Cookie = extractCookie(s2Login);

    // 1. Concurrent same-slot booking attempts (no staff) -> [201, 409]
    const raceDate = futureDateStr(20);
    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/bookings")
        .set("Cookie", cust.cookie)
        .set("Origin", ORIGIN)
        .send({
          serviceId: svc1.id,
          startDate: raceDate,
          timeSlot: "09:00 AM",
          servicePinCode: "400001",
        }),
      request(app.getHttpServer())
        .post("/api/v1/bookings")
        .set("Cookie", cust.cookie)
        .set("Origin", ORIGIN)
        .send({
          serviceId: svc1.id,
          startDate: raceDate,
          timeSlot: "09:00 AM",
          servicePinCode: "400001",
        }),
    ]);
    expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([201, 409]);
    const winnerBookingId = (
      r1.status === 201 ? r1.body.booking.id : r2.body.booking.id
    ) as string;

    // 2. Concurrent same-staff booking attempts -> [201, 409]
    const staffRaceDate = futureDateStr(21);
    const [sr1, sr2] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/bookings")
        .set("Cookie", cust.cookie)
        .set("Origin", ORIGIN)
        .send({
          serviceId: svc1.id,
          staffId: staff1Id,
          startDate: staffRaceDate,
          timeSlot: "10:30 AM",
          servicePinCode: "400001",
        }),
      request(app.getHttpServer())
        .post("/api/v1/bookings")
        .set("Cookie", cust.cookie)
        .set("Origin", ORIGIN)
        .send({
          serviceId: svc1.id,
          staffId: staff1Id,
          startDate: staffRaceDate,
          timeSlot: "10:30 AM",
          servicePinCode: "400001",
        }),
    ]);
    expect([sr1.status, sr2.status].sort((a, b) => a - b)).toEqual([201, 409]);

    // 3. Offer winnerBookingId to team -> staff sees masked contact -> concurrent ACCEPT -> [200, 409]
    await request(app.getHttpServer())
      .patch(`/api/v1/bookings/${winnerBookingId}`)
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .send({ staffOfferAction: "OFFER" })
      .expect(200);

    const detailMasked = await request(app.getHttpServer())
      .get(`/api/v1/bookings/${winnerBookingId}`)
      .set("Cookie", s2Cookie)
      .expect(200);
    expect(detailMasked.body.accessContext.customerContactMasked).toBe(true);
    expect(detailMasked.body.booking.serviceAddress).toBeNull();
    expect(detailMasked.body.booking.customer.email).toBeNull();

    const [acc1, acc2] = await Promise.all([
      request(app.getHttpServer())
        .patch(`/api/v1/bookings/${winnerBookingId}`)
        .set("Cookie", s1Cookie)
        .set("Origin", ORIGIN)
        .send({ staffAction: "ACCEPT" }),
      request(app.getHttpServer())
        .patch(`/api/v1/bookings/${winnerBookingId}`)
        .set("Cookie", s2Cookie)
        .set("Origin", ORIGIN)
        .send({ staffAction: "ACCEPT" }),
    ]);
    expect([acc1.status, acc2.status].sort((a, b) => a - b)).toEqual([200, 409]);

    // 4. Skill mismatch & leave rejection on assignment
    const svc2Book = await request(app.getHttpServer())
      .post("/api/v1/bookings")
      .set("Cookie", cust.cookie)
      .set("Origin", ORIGIN)
      .send({
        serviceId: svc2.id,
        startDate: leaveDate,
        timeSlot: "02:00 PM",
        servicePinCode: "400001",
      })
      .expect(201);
    await request(app.getHttpServer())
      .patch(`/api/v1/bookings/${svc2Book.body.booking.id}`)
      .set("Cookie", provA.cookie)
      .set("Origin", ORIGIN)
      .send({ staffId: staff1Id })
      .expect(409); // staff1 is on leaveDate

    // 5. Rescheduling buffer regression test (bookingBufferMinutes = 30, duration = 60)
    const bufDate = futureDateStr(24);
    // Book 09:00 AM - 10:00 AM (with 30m buffer -> blocks until 10:30 AM, so 10:00 AM - 11:00 AM overlaps buffer, 10:30 AM - 11:30 AM is valid!)
    await request(app.getHttpServer())
      .post("/api/v1/bookings")
      .set("Cookie", cust.cookie)
      .set("Origin", ORIGIN)
      .send({
        serviceId: svc1.id,
        startDate: bufDate,
        timeSlot: "09:00 AM",
        servicePinCode: "400001",
      })
      .expect(201);

    const movable = await request(app.getHttpServer())
      .post("/api/v1/bookings")
      .set("Cookie", cust.cookie)
      .set("Origin", ORIGIN)
      .send({
        serviceId: svc1.id,
        startDate: bufDate,
        timeSlot: "02:00 PM",
        servicePinCode: "400001",
      })
      .expect(201);

    // Violates 30-min buffer (10:00 AM touches 09:00-10:00 + 30m buffer) -> 409
    await request(app.getHttpServer())
      .patch(`/api/v1/bookings/${movable.body.booking.id}`)
      .set("Cookie", cust.cookie)
      .set("Origin", ORIGIN)
      .send({ startDate: bufDate, timeSlot: "10:00 AM" })
      .expect(409);

    // Respects 30-min buffer (10:30 AM) -> 200
    await request(app.getHttpServer())
      .patch(`/api/v1/bookings/${movable.body.booking.id}`)
      .set("Cookie", cust.cookie)
      .set("Origin", ORIGIN)
      .send({ startDate: bufDate, timeSlot: "10:30 AM" })
      .expect(200);

    // Cross-provider staff/booking denial
    await request(app.getHttpServer())
      .patch(`/api/v1/bookings/${movable.body.booking.id}`)
      .set("Cookie", provB.cookie)
      .set("Origin", ORIGIN)
      .send({ status: "CANCELLED" })
      .expect(403);
  });

  it("enforces per-user booking rate limit (10/min -> 429)", async () => {
    const rlCust = await registerAndLogin("rlcust", "CUSTOMER");
    const prov = await registerAndLogin("rlprov", "PROVIDER");
    await prisma.user.update({
      where: { id: prov.user.id },
      data: { isVerifiedProvider: true, servicePinCodes: ["400001"] },
    });
    const cat = await prisma.category.create({
      data: { name: "P3D RL Cat", slug: `p3d-rl-cat-${Date.now()}` },
    });
    const svc = await prisma.service.create({
      data: {
        title: "P3D RL Svc",
        slug: `p3d-rl-svc-${Date.now()}`,
        description: "Rate limit test service",
        price: 300,
        categoryId: cat.id,
        providerId: prov.user.id,
        status: "PUBLISHED",
      },
    });

    // 10 requests allowed (even if validation/pin fails, rate limit is checked first)
    for (let i = 0; i < 10; i++) {
      await request(app.getHttpServer())
        .post("/api/v1/bookings")
        .set("Cookie", rlCust.cookie)
        .set("Origin", ORIGIN)
        .send({ serviceId: svc.id, startDate: futureDateStr(30 + i), timeSlot: "09:00 AM", servicePinCode: "110001" })
        .expect(400);
    }
    // 11th request -> 429
    await request(app.getHttpServer())
      .post("/api/v1/bookings")
      .set("Cookie", rlCust.cookie)
      .set("Origin", ORIGIN)
      .send({ serviceId: svc.id, startDate: futureDateStr(45), timeSlot: "09:00 AM", servicePinCode: "400001" })
      .expect(429);
  });
});
