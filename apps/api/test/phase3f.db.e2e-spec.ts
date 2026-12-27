import "reflect-metadata";
import cookieParser from "cookie-parser";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { Prisma, PrismaClient } from "@prisma/client";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { AuthModule } from "../src/auth/auth.module";
import { PRISMA_CLIENT } from "../src/auth/auth.service";
import { ReviewsService } from "../src/reviews/reviews.service";

const TEST_DB_URL = process.env.AUTH_TEST_DATABASE_URL;
const describeIfDb = TEST_DB_URL ? describe : describe.skip;
const ORIGIN = "http://localhost:3000";

function extractCookie(res: request.Response): string {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const found = list.find((c) => c.startsWith("crescent_session="));
  return found ? found.split(";")[0] : "";
}

describeIfDb("Phase 3F Reviews — Real PostgreSQL (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;

  async function cleanPhase3fRows() {
    await prisma.review.deleteMany({
      where: {
        OR: [
          { author: { email: { startsWith: "p3f-" } } },
          { service: { provider: { email: { startsWith: "p3f-" } } } },
        ],
      },
    });
    await prisma.booking.deleteMany({
      where: {
        OR: [
          { customer: { email: { startsWith: "p3f-" } } },
          { provider: { email: { startsWith: "p3f-" } } },
        ],
      },
    });
    await prisma.service.deleteMany({
      where: { provider: { email: { startsWith: "p3f-" } } },
    });
    await prisma.category.deleteMany({
      where: { slug: { startsWith: "p3f-" } },
    });
    await prisma.user.deleteMany({
      where: { email: { startsWith: "p3f-" } },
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
    await cleanPhase3fRows();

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
      await cleanPhase3fRows();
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
    const email = `p3f-${prefix}-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 6)}@crescent.local`;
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
    return {
      user: reg.body.user as { id: string; email: string },
      cookie: extractCookie(reg),
      password,
    };
  }

  it("handles public GET, customer POST validation/concurrency/aggregates, provider PATCH, and ADMIN/SUPER_ADMIN moderation", async () => {
    const cust1 = await registerAndLogin("cust1", "CUSTOMER");
    const cust2 = await registerAndLogin("cust2", "CUSTOMER");
    const prov1 = await registerAndLogin("prov1", "PROVIDER");
    const prov2 = await registerAndLogin("prov2", "PROVIDER");
    const admin = await registerAndLogin("admin", "CUSTOMER");
    const superAdmin = await registerAndLogin("sadmin", "CUSTOMER");

    await prisma.user.update({
      where: { id: admin.user.id },
      data: { role: "ADMIN" },
    });
    await prisma.user.update({
      where: { id: superAdmin.user.id },
      data: { role: "SUPER_ADMIN" },
    });

    const cat = await prisma.category.create({
      data: { name: "P3F Cat", slug: `p3f-cat-${Date.now()}` },
    });
    const svc1 = await prisma.service.create({
      data: {
        title: "P3F Service 1",
        slug: `p3f-svc1-${Date.now()}`,
        description: "Review test service 1",
        price: 500,
        categoryId: cat.id,
        providerId: prov1.user.id,
        status: "PUBLISHED",
      },
    });
    const svc2 = await prisma.service.create({
      data: {
        title: "P3F Service 2",
        slug: `p3f-svc2-${Date.now()}`,
        description: "Review test service 2",
        price: 600,
        categoryId: cat.id,
        providerId: prov2.user.id,
        status: "PUBLISHED",
      },
    });

    const completedB1 = await prisma.booking.create({
      data: {
        bookingNumber: `P3F-C1-${Date.now()}`,
        status: "COMPLETED",
        startDate: new Date(Date.now() - 86_400_000),
        timeSlot: "09:00 AM",
        totalPrice: 500,
        customerId: cust1.user.id,
        providerId: prov1.user.id,
        serviceId: svc1.id,
      },
    });
    const completedB2 = await prisma.booking.create({
      data: {
        bookingNumber: `P3F-C2-${Date.now()}`,
        status: "COMPLETED",
        startDate: new Date(Date.now() - 86_400_000),
        timeSlot: "10:30 AM",
        totalPrice: 500,
        customerId: cust2.user.id,
        providerId: prov1.user.id,
        serviceId: svc1.id,
      },
    });
    const pendingB = await prisma.booking.create({
      data: {
        bookingNumber: `P3F-P1-${Date.now()}`,
        status: "PENDING",
        startDate: new Date(Date.now() + 86_400_000),
        timeSlot: "12:00 PM",
        totalPrice: 600,
        customerId: cust1.user.id,
        providerId: prov2.user.id,
        serviceId: svc2.id,
      },
    });

    // OriginGuard on POST & PATCH
    await request(app.getHttpServer())
      .post("/api/v1/reviews")
      .set("Cookie", cust1.cookie)
      .send({ serviceId: svc1.id, bookingId: completedB1.id, rating: 5, comment: "Great service!" })
      .expect(403);

    // Unauthenticated POST -> 401
    await request(app.getHttpServer())
      .post("/api/v1/reviews")
      .set("Origin", ORIGIN)
      .send({ serviceId: svc1.id, rating: 5, comment: "Great service!" })
      .expect(401);

    // Invalid service -> 404
    await request(app.getHttpServer())
      .post("/api/v1/reviews")
      .set("Cookie", cust1.cookie)
      .set("Origin", ORIGIN)
      .send({ serviceId: "nonexistent-svc", rating: 5, comment: "Great service!" })
      .expect(404);

    // Self-review -> 403
    await request(app.getHttpServer())
      .post("/api/v1/reviews")
      .set("Cookie", prov1.cookie)
      .set("Origin", ORIGIN)
      .send({ serviceId: svc1.id, rating: 5, comment: "Reviewing my own!" })
      .expect(403);

    // Non-completed booking -> 403
    await request(app.getHttpServer())
      .post("/api/v1/reviews")
      .set("Cookie", cust1.cookie)
      .set("Origin", ORIGIN)
      .send({ serviceId: svc2.id, bookingId: pendingB.id, rating: 5, comment: "Not completed yet" })
      .expect(403);

    // Another customer's booking -> 404
    await request(app.getHttpServer())
      .post("/api/v1/reviews")
      .set("Cookie", cust1.cookie)
      .set("Origin", ORIGIN)
      .send({ serviceId: svc1.id, bookingId: completedB2.id, rating: 5, comment: "Not my booking" })
      .expect(404);

    // Concurrent duplicate submissions on completedB1 -> [201, 409]
    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/reviews")
        .set("Cookie", cust1.cookie)
        .set("Origin", ORIGIN)
        .send({
          serviceId: svc1.id,
          bookingId: completedB1.id,
          rating: 5,
          title: "Awesome",
          comment: "Super clean and punctual!",
        }),
      request(app.getHttpServer())
        .post("/api/v1/reviews")
        .set("Cookie", cust1.cookie)
        .set("Origin", ORIGIN)
        .send({
          serviceId: svc1.id,
          bookingId: completedB1.id,
          rating: 4,
          comment: "Duplicate race attempt!",
        }),
    ]);
    expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([201, 409]);
    const winnerReviewId = (
      r1.status === 201 ? r1.body.review.id : r2.body.review.id
    ) as string;
    const winnerRating = (
      r1.status === 201 ? r1.body.review.rating : r2.body.review.rating
    ) as number;

    // Duplicate non-concurrent -> 409
    const dupRes = await request(app.getHttpServer())
      .post("/api/v1/reviews")
      .set("Cookie", cust1.cookie)
      .set("Origin", ORIGIN)
      .send({
        serviceId: svc1.id,
        bookingId: completedB1.id,
        rating: 5,
        comment: "Duplicate again",
      })
      .expect(409);
    expect(dupRes.body).toEqual({
      error: "A review has already been submitted for this booking.",
    });

    // Second customer submits rating 3 (auto-selecting completedB2)
    await request(app.getHttpServer())
      .post("/api/v1/reviews")
      .set("Cookie", cust2.cookie)
      .set("Origin", ORIGIN)
      .send({
        serviceId: svc1.id,
        rating: 3,
        comment: "Good overall experience.",
      })
      .expect(201);

    const svcAfterTwo = await prisma.service.findUniqueOrThrow({
      where: { id: svc1.id },
    });
    expect(svcAfterTwo.ratingCount).toBe(2);
    expect(svcAfterTwo.ratingAvg).toBe(Number(((winnerRating + 3) / 2).toFixed(2)));

    // Public GET (anonymous) + serviceId & providerId filters
    const pubBySvc = await request(app.getHttpServer())
      .get(`/api/v1/reviews?serviceId=${svc1.id}`)
      .expect(200);
    expect(pubBySvc.body.reviews).toHaveLength(2);

    const pubByProv = await request(app.getHttpServer())
      .get(`/api/v1/reviews?providerId=${prov1.user.id}`)
      .expect(200);
    expect(pubByProv.body.reviews).toHaveLength(2);

    // PATCH OriginGuard & invalid ID
    await request(app.getHttpServer())
      .patch(`/api/v1/reviews/${winnerReviewId}`)
      .set("Cookie", prov1.cookie)
      .send({ reply: "Thank you!" })
      .expect(403);

    await request(app.getHttpServer())
      .patch("/api/v1/reviews/nonexistent-review-id")
      .set("Cookie", prov1.cookie)
      .set("Origin", ORIGIN)
      .send({ reply: "Thank you!" })
      .expect(404);

    // Cross-provider reply -> 403
    await request(app.getHttpServer())
      .patch(`/api/v1/reviews/${winnerReviewId}`)
      .set("Cookie", prov2.cookie)
      .set("Origin", ORIGIN)
      .send({ reply: "Not my service!" })
      .expect(403);

    // Owning provider replies -> 200
    const replyRes = await request(app.getHttpServer())
      .patch(`/api/v1/reviews/${winnerReviewId}`)
      .set("Cookie", prov1.cookie)
      .set("Origin", ORIGIN)
      .send({ reply: "Thank you for choosing us!" })
      .expect(200);
    expect(replyRes.body.review.reply).toBe("Thank you for choosing us!");
    expect(replyRes.body.review.repliedAt).toBeTruthy();

    // ADMIN moderates winnerReviewId -> REJECTED -> excluded from default GET & ratingAvg recomputed
    await request(app.getHttpServer())
      .patch(`/api/v1/reviews/${winnerReviewId}`)
      .set("Cookie", admin.cookie)
      .set("Origin", ORIGIN)
      .send({ status: "REJECTED" })
      .expect(200);

    const pubAfterReject = await request(app.getHttpServer())
      .get(`/api/v1/reviews?serviceId=${svc1.id}`)
      .expect(200);
    expect(pubAfterReject.body.reviews).toHaveLength(1);

    const allScope = await request(app.getHttpServer())
      .get(`/api/v1/reviews?serviceId=${svc1.id}&scope=all`)
      .expect(200);
    expect(allScope.body.reviews).toHaveLength(2);

    const svcAfterReject = await prisma.service.findUniqueOrThrow({
      where: { id: svc1.id },
    });
    expect(svcAfterReject.ratingCount).toBe(1);
    expect(svcAfterReject.ratingAvg).toBe(3);

    // SUPER_ADMIN restores APPROVED -> ratingAvg & ratingCount restored
    await request(app.getHttpServer())
      .patch(`/api/v1/reviews/${winnerReviewId}`)
      .set("Cookie", superAdmin.cookie)
      .set("Origin", ORIGIN)
      .send({ status: "APPROVED" })
      .expect(200);

    const svcAfterRestore = await prisma.service.findUniqueOrThrow({
      where: { id: svc1.id },
    });
    expect(svcAfterRestore.ratingCount).toBe(2);
    expect(svcAfterRestore.ratingAvg).toBe(Number(((winnerRating + 3) / 2).toFixed(2)));
  }, 20_000);

  it("re-throws unrelated Prisma errors rather than swallowing them in createReview", async () => {
    const fakePrisma = {
      service: {
        findUnique: async () => ({ id: "s1", providerId: "p1" }),
      },
      booking: {
        findUnique: async () => ({
          id: "b1",
          customerId: "c1",
          serviceId: "s1",
          status: "COMPLETED",
          review: null,
        }),
      },
      $transaction: async () => {
        throw new Prisma.PrismaClientKnownRequestError("Unrelated DB failure", {
          code: "P2003",
          clientVersion: "6.19.3",
          meta: { field_name: "authorId" },
        });
      },
    } as unknown as PrismaClient;

    const svc = new ReviewsService(fakePrisma);
    await expect(
      svc.createReview(
        {
          id: "c1",
          email: "c1@crescent.local",
          name: "C1",
          firstName: "C",
          lastName: "1",
          role: "CUSTOMER",
          avatarUrl: null,
          isVerifiedProvider: false,
          isActive: true,
          employerId: null,
        },
        { serviceId: "s1", bookingId: "b1", rating: 5, comment: "Nice service!" }
      )
    ).rejects.toThrow("Unrelated DB failure");
  });
});
