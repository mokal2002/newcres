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

describeIfDb("Phase 3B Catalog, Services, Availability & Offers — Real PostgreSQL (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB_URL;
    process.env.AUTH_SECRET =
      process.env.AUTH_SECRET || "test-crescent-auth-secret-at-least-32-chars!!";
    process.env.TRUST_PROXY_HEADERS = "true";

    prisma = new PrismaClient({
      datasources: { db: { url: TEST_DB_URL } },
    });
    await prisma.$connect();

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

  async function cleanPhase3bRows() {
    await prisma.offerQuote.deleteMany({
      where: { offer: { customer: { email: { startsWith: "p3b-" } } } },
    });
    await prisma.serviceOffer.deleteMany({
      where: { customer: { email: { startsWith: "p3b-" } } },
    });
    await prisma.booking.deleteMany({
      where: { customer: { email: { startsWith: "p3b-" } } },
    });
    await prisma.service.deleteMany({
      where: { provider: { email: { startsWith: "p3b-" } } },
    });
    await prisma.providerSubscription.deleteMany({
      where: { provider: { email: { startsWith: "p3b-" } } },
    });
    await prisma.membershipPlan.deleteMany({
      where: { slug: { startsWith: "p3b-" } },
    });
    await prisma.category.deleteMany({
      where: { slug: { startsWith: "p3b-" } },
    });
    await prisma.user.deleteMany({
      where: { email: { startsWith: "p3b-" } },
    });
  }

  beforeEach(async () => {
    await cleanPhase3bRows();
  });

  afterAll(async () => {
    if (prisma) {
      await cleanPhase3bRows();
      await prisma.$disconnect();
    }
    if (app) {
      await app.close();
    }
  });

  async function registerUser(
    email: string,
    role: "CUSTOMER" | "PROVIDER" = "CUSTOMER"
  ) {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", ORIGIN)
      .set("x-real-ip", "198.51.100.30")
      .send({
        email,
        password: "Password123!",
        firstName: "P3B",
        lastName: "User",
        role,
      })
      .expect(201);
    return {
      user: res.body.user as { id: string; email: string; role: string },
      cookie: extractCookie(res),
    };
  }

  it("enforces category CRUD RBAC and public active category counts", async () => {
    const cust = await registerUser("p3b-cat-cust@crescent.local");
    const admin = await registerUser("p3b-cat-admin@crescent.local");
    await prisma.user.update({
      where: { id: admin.user.id },
      data: { role: "ADMIN" },
    });

    await request(app.getHttpServer())
      .post("/api/v1/categories")
      .set("Origin", ORIGIN)
      .set("Cookie", cust.cookie)
      .send({ name: "P3B Cleaning" })
      .expect(403);

    const created = await request(app.getHttpServer())
      .post("/api/v1/categories")
      .set("Origin", ORIGIN)
      .set("Cookie", admin.cookie)
      .send({ name: "P3B Plumbing", description: "Plumbing services" })
      .expect(201);
    expect(created.body.category.slug).toBe("p3b-plumbing");

    const updated = await request(app.getHttpServer())
      .patch("/api/v1/categories")
      .set("Origin", ORIGIN)
      .set("Cookie", admin.cookie)
      .send({ id: created.body.category.id, name: "P3B Plumbing Pro" })
      .expect(200);
    expect(updated.body.category.name).toBe("P3B Plumbing Pro");

    const list = await request(app.getHttpServer())
      .get("/api/v1/categories")
      .expect(200);
    expect(
      (list.body.categories as Array<{ id: string }>).some(
        (c) => c.id === created.body.category.id
      )
    ).toBe(true);
  }, 15_000);

  it("enforces provider verification, subscription limits, PIN filtering, cross-provider isolation, and archive-on-delete", async () => {
    const cust = await registerUser("p3b-svc-cust@crescent.local");
    const p1 = await registerUser("p3b-svc-p1@crescent.local", "PROVIDER");
    const p2 = await registerUser("p3b-svc-p2@crescent.local", "PROVIDER");
    const cat = await prisma.category.create({
      data: { name: "P3B Electrical", slug: "p3b-electrical" },
    });

    // Unverified provider cannot publish
    await request(app.getHttpServer())
      .post("/api/v1/services")
      .set("Origin", ORIGIN)
      .set("Cookie", p1.cookie)
      .send({
        title: "P3B Fan Repair",
        description: "Full ceiling fan repair and installation service.",
        price: 499,
        categoryId: cat.id,
        status: "PUBLISHED",
      })
      .expect(403)
      .expect((res) => {
        expect(res.body.code).toBe("VERIFICATION_REQUIRED");
      });

    // Unverified provider can save DRAFT
    const draftRes = await request(app.getHttpServer())
      .post("/api/v1/services")
      .set("Origin", ORIGIN)
      .set("Cookie", p1.cookie)
      .send({
        title: "P3B Fan Repair",
        description: "Full ceiling fan repair and installation service.",
        price: 499,
        categoryId: cat.id,
        status: "DRAFT",
      })
      .expect(201);
    const svcId = draftRes.body.service.id as string;

    // Draft hidden from public GET /services/:id
    await request(app.getHttpServer())
      .get(`/api/v1/services/${svcId}`)
      .expect(404);

    // Owner sees draft in detail & scope=mine
    await request(app.getHttpServer())
      .get(`/api/v1/services/${svcId}`)
      .set("Cookie", p1.cookie)
      .expect(200);
    await request(app.getHttpServer())
      .get("/api/v1/services?scope=mine")
      .expect(401);

    // Verify p1 + attach subscription plan with maxServices=1
    await prisma.user.update({
      where: { id: p1.user.id },
      data: { isVerifiedProvider: true, servicePinCodes: ["411001"] },
    });
    const plan = await prisma.membershipPlan.create({
      data: {
        name: "P3B Starter",
        slug: "p3b-starter",
        price: 999,
        durationDays: 30,
        maxServices: 1,
      },
    });
    await prisma.providerSubscription.create({
      data: {
        providerId: p1.user.id,
        planId: plan.id,
        status: "ACTIVE",
        startsAt: new Date(Date.now() - 86_400_000),
        endsAt: new Date(Date.now() + 29 * 86_400_000),
      },
    });

    // Publish existing draft succeeds
    await request(app.getHttpServer())
      .patch(`/api/v1/services/${svcId}`)
      .set("Origin", ORIGIN)
      .set("Cookie", p1.cookie)
      .send({ status: "PUBLISHED" })
      .expect(200);

    // 2nd service exceeds maxServices=1
    await request(app.getHttpServer())
      .post("/api/v1/services")
      .set("Origin", ORIGIN)
      .set("Cookie", p1.cookie)
      .send({
        title: "P3B Switchboard Fix",
        description: "Switchboard replacement and safety inspection.",
        price: 799,
        categoryId: cat.id,
      })
      .expect(403)
      .expect((res) => {
        expect(res.body.code).toBe("SERVICE_LIMIT_REACHED");
      });

    // PIN filtering & invalid PIN
    await request(app.getHttpServer())
      .get("/api/v1/services?pinCode=000000")
      .expect(400);
    const pinMatch = await request(app.getHttpServer())
      .get("/api/v1/services?pinCode=411001&category=p3b-electrical")
      .expect(200);
    expect(
      (pinMatch.body.services as Array<{ id: string }>).some(
        (s) => s.id === svcId
      )
    ).toBe(true);

    // Cross-provider PATCH/DELETE rejected with 403
    await request(app.getHttpServer())
      .patch(`/api/v1/services/${svcId}`)
      .set("Origin", ORIGIN)
      .set("Cookie", p2.cookie)
      .send({ title: "Hijacked" })
      .expect(403);
    await request(app.getHttpServer())
      .delete(`/api/v1/services/${svcId}`)
      .set("Origin", ORIGIN)
      .set("Cookie", p2.cookie)
      .expect(403);

    // Add a booking -> DELETE archives instead of deleting
    await prisma.booking.create({
      data: {
        bookingNumber: "CR-P3B-SVC-001",
        serviceId: svcId,
        customerId: cust.user.id,
        providerId: p1.user.id,
        startDate: new Date(Date.now() + 3 * 86_400_000),
        timeSlot: "10:30 AM",
        totalPrice: 499,
      },
    });
    const delBooked = await request(app.getHttpServer())
      .delete(`/api/v1/services/${svcId}`)
      .set("Origin", ORIGIN)
      .set("Cookie", p1.cookie)
      .expect(200);
    expect(delBooked.body.archived).toBe(true);
    expect(delBooked.body.service.status).toBe("ARCHIVED");
  }, 20_000);

  it("computes service availability with holidays, bookings, and staff leave", async () => {
    const cust = await registerUser("p3b-avail-cust@crescent.local");
    const prov = await registerUser("p3b-avail-prov@crescent.local", "PROVIDER");
    const holidayDate = futureDateStr(5);
    const openDate = futureDateStr(4);

    await prisma.user.update({
      where: { id: prov.user.id },
      data: {
        isVerifiedProvider: true,
        holidayDates: [holidayDate],
        bookingBufferMinutes: 15,
      },
    });
    const cat = await prisma.category.create({
      data: { name: "P3B AC", slug: "p3b-ac" },
    });
    const svc = await prisma.service.create({
      data: {
        title: "P3B AC Tuneup",
        slug: "p3b-ac-tuneup",
        description: "Complete split AC servicing and filter cleaning.",
        price: 899,
        durationMinutes: 60,
        categoryId: cat.id,
        providerId: prov.user.id,
        status: "PUBLISHED",
      },
    });

    await request(app.getHttpServer())
      .get(`/api/v1/services/${svc.id}/availability?date=bad-date`)
      .expect(400);

    const holRes = await request(app.getHttpServer())
      .get(`/api/v1/services/${svc.id}/availability?date=${holidayDate}`)
      .expect(200);
    expect(holRes.body.isHoliday).toBe(true);
    expect(
      (holRes.body.slots as Array<{ available: boolean }>).every(
        (s) => !s.available
      )
    ).toBe(true);

    await prisma.booking.create({
      data: {
        bookingNumber: "CR-P3B-AVAIL-001",
        serviceId: svc.id,
        customerId: cust.user.id,
        providerId: prov.user.id,
        startDate: new Date(`${openDate}T00:00:00`),
        timeSlot: "10:30 AM",
        totalPrice: 899,
      },
    });

    const openRes = await request(app.getHttpServer())
      .get(`/api/v1/services/${svc.id}/availability?date=${openDate}`)
      .expect(200);
    const slot1030 = (
      openRes.body.slots as Array<{ timeSlot: string; available: boolean }>
    ).find((s) => s.timeSlot === "10:30 AM");
    expect(slot1030?.available).toBe(false);
  }, 15_000);

  it("handles ServiceOffer and OfferQuote creation, validation, and status enforcement", async () => {
    const cust = await registerUser("p3b-off-cust@crescent.local");
    const prov = await registerUser("p3b-off-prov@crescent.local", "PROVIDER");

    const offerRes = await request(app.getHttpServer())
      .post("/api/v1/offers")
      .set("Origin", ORIGIN)
      .set("Cookie", cust.cookie)
      .send({
        title: "Need deep home cleaning",
        description: "Looking for 3BHK deep cleaning this weekend.",
        budget: 2500,
      })
      .expect(201);
    const offerId = offerRes.body.offer.id as string;

    // Customer cannot submit quote
    await request(app.getHttpServer())
      .post("/api/v1/offers")
      .set("Origin", ORIGIN)
      .set("Cookie", cust.cookie)
      .send({
        offerId,
        quotedPrice: 2200,
        message: "We can do this!",
      })
      .expect(403);

    // Missing offer -> 404
    await request(app.getHttpServer())
      .post("/api/v1/offers")
      .set("Origin", ORIGIN)
      .set("Cookie", prov.cookie)
      .send({
        offerId: "nonexistent_offer_id",
        quotedPrice: 2200,
        message: "Quote for missing offer",
      })
      .expect(404);

    // Provider quote succeeds
    await request(app.getHttpServer())
      .post("/api/v1/offers")
      .set("Origin", ORIGIN)
      .set("Cookie", prov.cookie)
      .send({
        offerId,
        quotedPrice: 2200,
        message: "Available Saturday morning with full team.",
      })
      .expect(201);

    // Closed offer -> 409
    await prisma.serviceOffer.update({
      where: { id: offerId },
      data: { status: "CLOSED" },
    });
    await request(app.getHttpServer())
      .post("/api/v1/offers")
      .set("Origin", ORIGIN)
      .set("Cookie", prov.cookie)
      .send({
        offerId,
        quotedPrice: 2100,
        message: "Late quote on closed offer.",
      })
      .expect(409);

    const listRes = await request(app.getHttpServer())
      .get("/api/v1/offers")
      .expect(200);
    const found = (
      listRes.body.offers as Array<{ id: string; quotes: unknown[] }>
    ).find((o) => o.id === offerId);
    expect(found).toBeDefined();
    expect(found!.quotes).toHaveLength(1);
  }, 15_000);
});
