import "reflect-metadata";
import cookieParser from "cookie-parser";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { PRISMA_CLIENT } from "../src/auth/auth.service";
import { MailService } from "../src/mail/mail.service";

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
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return d.toISOString().slice(0, 10);
}

describeIfDb("Phase 4E Solo-Provider Booking Concurrency (Model C) — Real PostgreSQL (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;

  let cust1Cookie = "";
  let cust2Cookie = "";
  let soloProviderId = "";
  let soloServiceA = "";
  let soloServiceB = "";
  let otherProviderService = "";

  let staffedProviderId = "";
  let staffedServiceA = "";
  let staffedServiceB = "";
  let staff1Id = "";
  let staff2Id = "";

  beforeAll(async () => {
    prisma = new PrismaClient({
      datasources: { db: { url: TEST_DB_URL } },
    });
    await prisma.$connect();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PRISMA_CLIENT)
      .useValue(prisma)
      .overrideProvider(MailService)
      .useValue({
        sendEmail: jest.fn().mockResolvedValue(undefined),
        sendMail: jest.fn().mockResolvedValue(undefined),
        sendPasswordResetEmail: jest.fn().mockResolvedValue(undefined),
        sendWelcomeEmail: jest.fn().mockResolvedValue(undefined),
      })
      .compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    app.use(cookieParser());
    app.setGlobalPrefix("api/v1");
    await app.init();

    const ts = Date.now();
    const pass = "Phase4ePass!2026";
    const bcrypt = await import("bcryptjs");
    const passwordHash = await bcrypt.hash(pass, 10);

    const c1 = await prisma.user.create({
      data: {
        name: "P4E Cust 1",
        email: `p4e-c1-${ts}@test.local`,
        passwordHash,
        role: "CUSTOMER",
        isActive: true,
      },
    });
    const c2 = await prisma.user.create({
      data: {
        name: "P4E Cust 2",
        email: `p4e-c2-${ts}@test.local`,
        passwordHash,
        role: "CUSTOMER",
        isActive: true,
      },
    });

    const solo = await prisma.user.create({
      data: {
        name: "P4E Solo Provider",
        email: `p4e-solo-${ts}@test.local`,
        passwordHash,
        role: "PROVIDER",
        isActive: true,
        isVerifiedProvider: true,
        bookingBufferMinutes: 15,
        minBookingNoticeMinutes: 0,
      },
    });
    soloProviderId = solo.id;

    const otherProv = await prisma.user.create({
      data: {
        name: "P4E Other Provider",
        email: `p4e-other-${ts}@test.local`,
        passwordHash,
        role: "PROVIDER",
        isActive: true,
        isVerifiedProvider: true,
        minBookingNoticeMinutes: 0,
      },
    });

    const staffed = await prisma.user.create({
      data: {
        name: "P4E Staffed Provider",
        email: `p4e-staffed-${ts}@test.local`,
        passwordHash,
        role: "PROVIDER",
        isActive: true,
        isVerifiedProvider: true,
        minBookingNoticeMinutes: 0,
      },
    });
    staffedProviderId = staffed.id;

    const cat = await prisma.category.create({
      data: { name: `P4E Cat ${ts}`, slug: `p4e-cat-${ts}`, isActive: true },
    });

    const sa = await prisma.service.create({
      data: {
        title: "Solo Service A",
        slug: `p4e-solo-a-${ts}`,
        description: "Desc",
        price: 500,
        durationMinutes: 60,
        status: "PUBLISHED",
        providerId: solo.id,
        categoryId: cat.id,
      },
    });
    soloServiceA = sa.id;

    const sb = await prisma.service.create({
      data: {
        title: "Solo Service B",
        slug: `p4e-solo-b-${ts}`,
        description: "Desc",
        price: 700,
        durationMinutes: 60,
        status: "PUBLISHED",
        providerId: solo.id,
        categoryId: cat.id,
      },
    });
    soloServiceB = sb.id;

    const so = await prisma.service.create({
      data: {
        title: "Other Provider Service",
        slug: `p4e-other-${ts}`,
        description: "Desc",
        price: 500,
        durationMinutes: 60,
        status: "PUBLISHED",
        providerId: otherProv.id,
        categoryId: cat.id,
      },
    });
    otherProviderService = so.id;

    const stA = await prisma.service.create({
      data: {
        title: "Staffed Service A",
        slug: `p4e-st-a-${ts}`,
        description: "Desc",
        price: 500,
        durationMinutes: 60,
        status: "PUBLISHED",
        providerId: staffed.id,
        categoryId: cat.id,
      },
    });
    staffedServiceA = stA.id;

    const stB = await prisma.service.create({
      data: {
        title: "Staffed Service B",
        slug: `p4e-st-b-${ts}`,
        description: "Desc",
        price: 500,
        durationMinutes: 60,
        status: "PUBLISHED",
        providerId: staffed.id,
        categoryId: cat.id,
      },
    });
    staffedServiceB = stB.id;

    const sm1 = await prisma.staffMember.create({
      data: { name: "Staff 1", providerId: staffed.id, isActive: true },
    });
    const sm2 = await prisma.staffMember.create({
      data: { name: "Staff 2", providerId: staffed.id, isActive: true },
    });
    staff1Id = sm1.id;
    staff2Id = sm2.id;

    const login = async (email: string) => {
      const r = await request(app.getHttpServer())
        .post("/api/v1/auth/login")
        .set("Origin", ORIGIN)
        .send({ email, password: pass });
      return extractCookie(r);
    };
    cust1Cookie = await login(c1.email);
    cust2Cookie = await login(c2.email);
  });

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
  });

  it("serializes concurrent cross-service bookings for a solo provider (repeated 3x) and leaves no partial records on 409", async () => {
    for (let round = 0; round < 3; round++) {
      const date = futureDateStr(5 + round);
      const outboxBefore = await prisma.notificationOutbox.count();
      const [r1, r2] = await Promise.all([
        request(app.getHttpServer())
          .post("/api/v1/bookings")
          .set("Origin", ORIGIN)
          .set("Cookie", cust1Cookie)
          .send({
            serviceId: soloServiceA,
            startDate: date,
            timeSlot: "10:00 AM",
            serviceAddress: "123 Test St",
          }),
        request(app.getHttpServer())
          .post("/api/v1/bookings")
          .set("Origin", ORIGIN)
          .set("Cookie", cust2Cookie)
          .send({
            serviceId: soloServiceB,
            startDate: date,
            timeSlot: "10:00 AM",
            serviceAddress: "456 Test St",
          }),
      ]);
      const statuses = [r1.status, r2.status].sort((a, b) => a - b);
      expect(statuses).toEqual([201, 409]);

      const countForDate = await prisma.booking.count({
        where: {
          providerId: soloProviderId,
          timeSlot: "10:00 AM",
          startDate: {
            gte: new Date(`${date}T00:00:00.000Z`),
            lte: new Date(`${date}T23:59:59.999Z`),
          },
        },
      });
      expect(countForDate).toBe(1);

      const outboxAfter = await prisma.notificationOutbox.count();
      expect(outboxAfter - outboxBefore).toBe(1);
    }
  });

  it("allows non-overlapping solo-provider bookings, allows different providers at same time, and blocks rescheduling into cross-service overlap", async () => {
    const date = futureDateStr(12);
    const b1 = await request(app.getHttpServer())
      .post("/api/v1/bookings")
      .set("Origin", ORIGIN)
      .set("Cookie", cust1Cookie)
      .send({
        serviceId: soloServiceA,
        startDate: date,
        timeSlot: "09:00 AM",
        serviceAddress: "123 Test St",
      });
    expect(b1.status).toBe(201);

    // Non-overlapping 12:00 PM (> 60m + 15m buffer) on Service B succeeds
    const b2 = await request(app.getHttpServer())
      .post("/api/v1/bookings")
      .set("Origin", ORIGIN)
      .set("Cookie", cust2Cookie)
      .send({
        serviceId: soloServiceB,
        startDate: date,
        timeSlot: "12:00 PM",
        serviceAddress: "456 Test St",
      });
    expect(b2.status).toBe(201);

    // Different provider at 09:00 AM succeeds
    const bOther = await request(app.getHttpServer())
      .post("/api/v1/bookings")
      .set("Origin", ORIGIN)
      .set("Cookie", cust2Cookie)
      .send({
        serviceId: otherProviderService,
        startDate: date,
        timeSlot: "09:00 AM",
        serviceAddress: "789 Test St",
      });
    expect(bOther.status).toBe(201);

    // Rescheduling b2 (Service B) into 09:00 AM (occupied by Service A) is rejected with 409
    const resched = await request(app.getHttpServer())
      .patch(`/api/v1/bookings/${b2.body.booking.id}`)
      .set("Origin", ORIGIN)
      .set("Cookie", cust2Cookie)
      .send({ startDate: date, timeSlot: "09:00 AM" });
    expect(resched.status).toBe(409);
  });

  it("preserves parallel capacity for staffed providers and enforces solo protection after all staff are deactivated", async () => {
    const date = futureDateStr(15);
    const [p1, p2] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/bookings")
        .set("Origin", ORIGIN)
        .set("Cookie", cust1Cookie)
        .send({
          serviceId: staffedServiceA,
          staffId: staff1Id,
          startDate: date,
          timeSlot: "11:00 AM",
          serviceAddress: "123 Test St",
        }),
      request(app.getHttpServer())
        .post("/api/v1/bookings")
        .set("Origin", ORIGIN)
        .set("Cookie", cust2Cookie)
        .send({
          serviceId: staffedServiceB,
          staffId: staff2Id,
          startDate: date,
          timeSlot: "11:00 AM",
          serviceAddress: "456 Test St",
        }),
    ]);
    expect([p1.status, p2.status]).toEqual([201, 201]);

    // Same staff cannot be double-booked at 02:00 PM
    const [s1, s2] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/bookings")
        .set("Origin", ORIGIN)
        .set("Cookie", cust1Cookie)
        .send({
          serviceId: staffedServiceA,
          staffId: staff1Id,
          startDate: date,
          timeSlot: "02:00 PM",
          serviceAddress: "123 Test St",
        }),
      request(app.getHttpServer())
        .post("/api/v1/bookings")
        .set("Origin", ORIGIN)
        .set("Cookie", cust2Cookie)
        .send({
          serviceId: staffedServiceB,
          staffId: staff1Id,
          startDate: date,
          timeSlot: "02:00 PM",
          serviceAddress: "456 Test St",
        }),
    ]);
    expect([s1.status, s2.status].sort((a, b) => a - b)).toEqual([201, 409]);

    // Deactivate all active staff on staffedProviderId -> now behaves as solo provider
    await prisma.staffMember.updateMany({
      where: { providerId: staffedProviderId },
      data: { isActive: false },
    });

    const dateAfterDeact = futureDateStr(16);
    const [d1, d2] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/bookings")
        .set("Origin", ORIGIN)
        .set("Cookie", cust1Cookie)
        .send({
          serviceId: staffedServiceA,
          startDate: dateAfterDeact,
          timeSlot: "10:00 AM",
          serviceAddress: "123 Test St",
        }),
      request(app.getHttpServer())
        .post("/api/v1/bookings")
        .set("Origin", ORIGIN)
        .set("Cookie", cust2Cookie)
        .send({
          serviceId: staffedServiceB,
          startDate: dateAfterDeact,
          timeSlot: "10:00 AM",
          serviceAddress: "456 Test St",
        }),
    ]);
    expect([d1.status, d2.status].sort((a, b) => a - b)).toEqual([201, 409]);
  });
});
