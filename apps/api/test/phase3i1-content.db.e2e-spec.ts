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

describeIfDb("Phase 3I.1 AdminContentModule — Real PostgreSQL (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;

  let customerCookie = "";
  let adminCookie = "";
  let superAdminCookie = "";

  let customerId = "";
  let providerId = "";
  let adminId = "";
  let categoryId = "";
  let serviceId = "";
  let bookingId = "";
  let reviewId = "";
  let offerId = "";

  async function cleanRows() {
    const users = await prisma.user.findMany({
      where: { email: { startsWith: "p3i1c-" } },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);
    if (userIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { adminId: { in: userIds } } });
      await prisma.review.deleteMany({ where: { authorId: { in: userIds } } });
      await prisma.serviceOffer.deleteMany({ where: { customerId: { in: userIds } } });
      await prisma.booking.deleteMany({
        where: { OR: [{ customerId: { in: userIds } }, { providerId: { in: userIds } }] },
      });
      await prisma.service.deleteMany({ where: { providerId: { in: userIds } } });
      await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await prisma.category.deleteMany({ where: { slug: { startsWith: "p3i1c-" } } });
    await prisma.reviewType.deleteMany({ where: { name: { startsWith: "P3I1C" } } });
    await prisma.city.deleteMany({ where: { name: { startsWith: "P3I1C" } } });
    await prisma.state.deleteMany({ where: { name: { startsWith: "P3I1C" } } });
    await prisma.country.deleteMany({ where: { code: "P3" } });
    await prisma.cmsPage.deleteMany({ where: { slug: { startsWith: "p3i1c-" } } });
    await prisma.blogPost.deleteMany({ where: { slug: { startsWith: "p3i1c-" } } });
  }

  async function createUser(
    email: string,
    role: "CUSTOMER" | "PROVIDER" | "ADMIN" | "SUPER_ADMIN",
    name: string
  ) {
    const reg = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", ORIGIN)
      .send({
        firstName: "P3I1C",
        lastName: name,
        email,
        password: "Password123!",
        role: role === "PROVIDER" ? "PROVIDER" : "CUSTOMER",
        businessName: role === "PROVIDER" ? `Biz ${name}` : undefined,
      });
    expect(reg.status).toBe(201);
    const id = reg.body.user.id as string;
    if (role !== "CUSTOMER" && role !== "PROVIDER") {
      await prisma.user.update({ where: { id }, data: { role } });
      const login = await request(app.getHttpServer())
        .post("/api/v1/auth/login")
        .set("Origin", ORIGIN)
        .send({ email, password: "Password123!" });
      expect(login.status).toBe(200);
      return { id, cookie: extractCookie(login) };
    }
    return { id, cookie: extractCookie(reg) };
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB_URL;
    process.env.AUTH_SECRET =
      process.env.AUTH_SECRET || "test-crescent-auth-secret-at-least-32-chars!!";
    process.env.TRUST_PROXY_HEADERS = "true";

    prisma = new PrismaClient({ datasources: { db: { url: TEST_DB_URL } } });
    await prisma.$connect();
    await cleanRows();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, AuthModule],
    })
      .overrideProvider(PRISMA_CLIENT)
      .useValue(prisma)
      .compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    app.use(cookieParser());
    app.setGlobalPrefix("api/v1");
    await app.init();

    const c = await createUser("p3i1c-cust@crescent.test", "CUSTOMER", "Cust");
    customerId = c.id;
    customerCookie = c.cookie;

    const p = await createUser("p3i1c-prov@crescent.test", "PROVIDER", "Prov");
    providerId = p.id;

    const a = await createUser("p3i1c-admin@crescent.test", "ADMIN", "Admin");
    adminId = a.id;
    adminCookie = a.cookie;

    const sa = await createUser("p3i1c-super@crescent.test", "SUPER_ADMIN", "Super");
    superAdminCookie = sa.cookie;

    const cat = await prisma.category.create({
      data: { name: "P3I1C Cat", slug: "p3i1c-cat" },
    });
    categoryId = cat.id;

    const svc = await prisma.service.create({
      data: {
        providerId,
        categoryId,
        title: "P3I1C Service",
        slug: `p3i1c-svc-${Date.now()}`,
        description: "Test service for Phase 3I.1 content",
        price: 600,
        durationMinutes: 60,
        status: "PUBLISHED",
      },
    });
    serviceId = svc.id;

    const now = Date.now();
    const bk = await prisma.booking.create({
      data: {
        bookingNumber: `P3I1C-B-${now}`,
        customerId,
        providerId,
        serviceId,
        startDate: new Date(now + 86_400_000),
        endDate: new Date(now + 90_000_000),
        totalPrice: 600,
        status: "COMPLETED",
        paymentStatus: "PAID",
      },
    });
    bookingId = bk.id;

    const rev = await prisma.review.create({
      data: {
        serviceId,
        bookingId,
        authorId: customerId,
        rating: 4,
        comment: "Solid work",
        status: "PENDING",
      },
    });
    reviewId = rev.id;

    const offer = await prisma.serviceOffer.create({
      data: {
        customerId,
        categoryId,
        title: "P3I1C Offer",
        description: "Need help with plumbing",
        budget: 1200,
        status: "OPEN",
      },
    });
    offerId = offer.id;
  });

  afterAll(async () => {
    await cleanRows();
    await prisma.$disconnect();
    await app.close();
  });

  it("enforces auth, OriginGuard, and moderates/deletes reviews while keeping ratingAvg/ratingCount consistent", async () => {
    expect((await request(app.getHttpServer()).get("/api/v1/admin/reviews")).status).toBe(401);
    expect(
      (await request(app.getHttpServer()).get("/api/v1/admin/reviews").set("Cookie", customerCookie)).status
    ).toBe(403);
    expect(
      (
        await request(app.getHttpServer())
          .post("/api/v1/admin/reviews")
          .set("Cookie", adminCookie)
          .send({ name: "P3I1C Quality" })
      ).status
    ).toBe(403);

    const rtRes = await request(app.getHttpServer())
      .post("/api/v1/admin/reviews")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ name: "P3I1C Quality", sortOrder: 1 });
    expect(rtRes.status).toBe(201);

    const approveRes = await request(app.getHttpServer())
      .patch("/api/v1/admin/reviews")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ id: reviewId, status: "APPROVED" });
    expect(approveRes.status).toBe(200);
    const svcAfterApprove = await prisma.service.findUnique({ where: { id: serviceId } });
    expect(svcAfterApprove?.ratingAvg).toBe(4);
    expect(svcAfterApprove?.ratingCount).toBe(1);

    const delRes = await request(app.getHttpServer())
      .delete(`/api/v1/admin/reviews?id=${reviewId}`)
      .set("Origin", ORIGIN)
      .set("Cookie", superAdminCookie);
    expect(delRes.status).toBe(200);
    const svcAfterDel = await prisma.service.findUnique({ where: { id: serviceId } });
    expect(svcAfterDel?.ratingAvg).toBe(0);
    expect(svcAfterDel?.ratingCount).toBe(0);
  });

  it("handles categories CRUD, reference protection, locations hierarchy, CMS HTML sanitization, offers, and AuditLogs", async () => {
    // Category create + delete protection when referenced
    const blockedDel = await request(app.getHttpServer())
      .delete(`/api/v1/admin/categories?id=${categoryId}`)
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie);
    expect(blockedDel.status).toBe(409);

    const createdCat = await request(app.getHttpServer())
      .post("/api/v1/admin/categories")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ name: "P3I1C Temp Category" });
    expect(createdCat.status).toBe(201);
    const tempCatId = createdCat.body.category.id as string;

    const delCat = await request(app.getHttpServer())
      .delete(`/api/v1/admin/categories?id=${tempCatId}`)
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie);
    expect(delCat.status).toBe(200);

    // Locations hierarchy
    const countryRes = await request(app.getHttpServer())
      .post("/api/v1/admin/locations")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ kind: "country", name: "P3I1C Land", code: "p3" });
    expect(countryRes.status).toBe(201);
    const countryId = countryRes.body.country.id as string;

    const stateRes = await request(app.getHttpServer())
      .post("/api/v1/admin/locations")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ kind: "state", name: "P3I1C State", countryId });
    expect(stateRes.status).toBe(201);
    const stateId = stateRes.body.state.id as string;

    const cityRes = await request(app.getHttpServer())
      .post("/api/v1/admin/locations")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ kind: "city", name: "P3I1C City", stateId });
    expect(cityRes.status).toBe(201);

    // CMS create + HTML sanitization
    const cmsRes = await request(app.getHttpServer())
      .post("/api/v1/admin/cms")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({
        kind: "page",
        title: "P3I1C Terms",
        slug: `p3i1c-terms-${Date.now()}`,
        content:
          '<p>Safe</p><script>alert(1)</script><iframe src="x"></iframe><a href="javascript:evil()" onclick="steal()">Link</a>',
      });
    expect(cmsRes.status).toBe(201);
    const content = cmsRes.body.page.content as string;
    expect(content).toContain("<p>Safe</p>");
    expect(content).not.toContain("<script");
    expect(content).not.toContain("<iframe");
    expect(content).not.toContain("onclick=");
    expect(content).not.toContain("javascript:");

    // Offers GET + PATCH
    const offersGet = await request(app.getHttpServer())
      .get("/api/v1/admin/offers")
      .set("Cookie", adminCookie);
    expect(offersGet.status).toBe(200);
    expect(offersGet.body.offers.some((o: { id: string }) => o.id === offerId)).toBe(true);

    const offerPatch = await request(app.getHttpServer())
      .patch("/api/v1/admin/offers")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ id: offerId, status: "CLOSED" });
    expect(offerPatch.status).toBe(200);
    expect(offerPatch.body.offer.status).toBe("CLOSED");

    const auditCount = await prisma.auditLog.count({
      where: { adminId },
    });
    expect(auditCount).toBeGreaterThanOrEqual(7);
  });
});
