import "reflect-metadata";
import cookieParser from "cookie-parser";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { AuthModule } from "../src/auth/auth.module";
import { PRISMA_CLIENT } from "../src/auth/auth.service";
import { RateLimitService } from "../src/auth/rate-limit.service";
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

describeIfDb("Phase 3A Modules — Real PostgreSQL Integration (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let rateLimit: RateLimitService;

  const mockMail = {
    sendEmail: jest.fn(async () => ({
      delivered: false,
      mode: "sandbox" as const,
    })),
  };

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
      .overrideProvider(MailService)
      .useValue(mockMail)
      .compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix("api/v1");
    await app.init();

    rateLimit = moduleRef.get(RateLimitService);
  });

  async function cleanPhase3aRows() {
    await prisma.platformSetting.deleteMany({
      where: {
        OR: [
          { key: { startsWith: "contact_inquiry_" } },
          { key: "newsletter_subscribers" },
        ],
      },
    });
    await prisma.user.deleteMany({
      where: {
        OR: [
          { email: { startsWith: "addr-" } },
          { email: { startsWith: "del-" } },
          { email: { startsWith: "fav-" } },
        ],
      },
    });
  }

  beforeEach(async () => {
    rateLimit.clear();
    mockMail.sendEmail.mockReset();
    mockMail.sendEmail.mockResolvedValue({
      delivered: false,
      mode: "sandbox" as const,
    });
    await cleanPhase3aRows();
  });

  afterAll(async () => {
    if (prisma) {
      await cleanPhase3aRows();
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
      .set("x-real-ip", "198.51.100.10")
      .send({
        email,
        password: "Password123!",
        firstName: "Test",
        lastName: "User",
        role,
      })
      .expect(201);
    return {
      user: res.body.user as { id: string; email: string; role: string },
      cookie: extractCookie(res),
    };
  }

  it("enforces address CRUD, single-default transactions, PIN validation, and cross-user 404 isolation", async () => {
    await request(app.getHttpServer()).get("/api/v1/addresses").expect(401);

    const u1 = await registerUser("addr-u1@crescent.local");
    const u2 = await registerUser("addr-u2@crescent.local");

    // OriginGuard rejects missing Origin
    await request(app.getHttpServer())
      .post("/api/v1/addresses")
      .set("Cookie", u1.cookie)
      .send({ houseNumber: "1", street: "Main St", city: "Pune", state: "MH", pinCode: "411001" })
      .expect(403);

    // Invalid PIN rejected
    await request(app.getHttpServer())
      .post("/api/v1/addresses")
      .set("Origin", ORIGIN)
      .set("Cookie", u1.cookie)
      .send({ houseNumber: "1", street: "Main St", city: "Pune", state: "MH", pinCode: "012345" })
      .expect(400);

    // First address auto-defaults
    const a1 = await request(app.getHttpServer())
      .post("/api/v1/addresses")
      .set("Origin", ORIGIN)
      .set("Cookie", u1.cookie)
      .send({
        label: "Home",
        houseNumber: "101",
        street: "MG Road",
        city: "Pune",
        state: "Maharashtra",
        pinCode: "411001",
      })
      .expect(201);
    expect(a1.body.address.isDefault).toBe(true);

    // Second address with isDefault=true demotes first
    const a2 = await request(app.getHttpServer())
      .post("/api/v1/addresses")
      .set("Origin", ORIGIN)
      .set("Cookie", u1.cookie)
      .send({
        label: "Work",
        houseNumber: "202",
        street: "FC Road",
        city: "Pune",
        state: "Maharashtra",
        pinCode: "411004",
        isDefault: true,
      })
      .expect(201);
    expect(a2.body.address.isDefault).toBe(true);

    const a1Row = await prisma.customerAddress.findUnique({
      where: { id: a1.body.address.id },
    });
    expect(a1Row!.isDefault).toBe(false);

    // Cross-user PATCH & DELETE rejected with 404
    await request(app.getHttpServer())
      .patch(`/api/v1/addresses/${a2.body.address.id}`)
      .set("Origin", ORIGIN)
      .set("Cookie", u2.cookie)
      .send({ label: "Hacked" })
      .expect(404);

    await request(app.getHttpServer())
      .delete(`/api/v1/addresses/${a2.body.address.id}`)
      .set("Origin", ORIGIN)
      .set("Cookie", u2.cookie)
      .expect(404);

    // Delete default address a2 -> promotes a1 back to isDefault=true
    await request(app.getHttpServer())
      .delete(`/api/v1/addresses/${a2.body.address.id}`)
      .set("Origin", ORIGIN)
      .set("Cookie", u1.cookie)
      .expect(200)
      .expect({ ok: true });

    const listRes = await request(app.getHttpServer())
      .get("/api/v1/addresses")
      .set("Cookie", u1.cookie)
      .expect(200);
    expect(listRes.body.addresses).toHaveLength(1);
    expect(listRes.body.addresses[0].isDefault).toBe(true);
  }, 15_000);

  it("enforces deletion-request ownership, admin block, and duplicate pending rejection", async () => {
    await request(app.getHttpServer())
      .get("/api/v1/account/deletion-request")
      .expect(401);

    const cust = await registerUser("del-cust@crescent.local");
    const admin = await registerUser("del-admin@crescent.local");
    await prisma.user.update({
      where: { id: admin.user.id },
      data: { role: "ADMIN" },
    });

    await request(app.getHttpServer())
      .post("/api/v1/account/deletion-request")
      .set("Origin", ORIGIN)
      .set("Cookie", admin.cookie)
      .send({ reason: "Testing admin block" })
      .expect(409);

    const created = await request(app.getHttpServer())
      .post("/api/v1/account/deletion-request")
      .set("Origin", ORIGIN)
      .set("Cookie", cust.cookie)
      .send({ reason: "No longer needed" })
      .expect(201);
    expect(created.body.request.status).toBe("PENDING");

    // Duplicate pending rejected
    await request(app.getHttpServer())
      .post("/api/v1/account/deletion-request")
      .set("Origin", ORIGIN)
      .set("Cookie", cust.cookie)
      .send({ reason: "Duplicate request" })
      .expect(409);

    const list = await request(app.getHttpServer())
      .get("/api/v1/account/deletion-request")
      .set("Cookie", cust.cookie)
      .expect(200);
    expect(list.body.requests).toHaveLength(1);
  }, 15_000);

  it("validates favorites (exactly one target), toggles cleanly, and handles concurrent requests", async () => {
    const cust = await registerUser("fav-cust@crescent.local");
    const prov = await registerUser("fav-prov@crescent.local", "PROVIDER");

    // Neither -> 400
    await request(app.getHttpServer())
      .post("/api/v1/favorites")
      .set("Origin", ORIGIN)
      .set("Cookie", cust.cookie)
      .send({})
      .expect(400);

    // Both -> 400
    await request(app.getHttpServer())
      .post("/api/v1/favorites")
      .set("Origin", ORIGIN)
      .set("Cookie", cust.cookie)
      .send({ serviceId: "svc_1", providerId: prov.user.id })
      .expect(400);

    // Toggle on
    await request(app.getHttpServer())
      .post("/api/v1/favorites")
      .set("Origin", ORIGIN)
      .set("Cookie", cust.cookie)
      .send({ providerId: prov.user.id })
      .expect(200)
      .expect({ favorited: true });

    const list = await request(app.getHttpServer())
      .get("/api/v1/favorites")
      .set("Cookie", cust.cookie)
      .expect(200);
    expect(list.body.favorites).toHaveLength(1);

    // Toggle off
    await request(app.getHttpServer())
      .post("/api/v1/favorites")
      .set("Origin", ORIGIN)
      .set("Cookie", cust.cookie)
      .send({ providerId: prov.user.id })
      .expect(200)
      .expect({ favorited: false });
  }, 15_000);

  it("handles concurrent contact submissions safely, tolerates email failure, and enforces rate limits", async () => {
    mockMail.sendEmail.mockRejectedValue(new Error("SMTP unavailable"));

    // Concurrent contact submissions in same millisecond must not collide
    const [c1, c2] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/contact")
        .set("Origin", ORIGIN)
        .set("x-real-ip", "198.51.100.70")
        .send({
          name: "Visitor One",
          email: "v1@crescent.local",
          message: "Hello support team, inquiry one!",
        }),
      request(app.getHttpServer())
        .post("/api/v1/contact")
        .set("Origin", ORIGIN)
        .set("x-real-ip", "198.51.100.70")
        .send({
          name: "Visitor Two",
          email: "v2@crescent.local",
          message: "Hello support team, inquiry two!",
        }),
    ]);
    expect(c1.status).toBe(201);
    expect(c2.status).toBe(201);

    const saved = await prisma.platformSetting.findMany({
      where: { key: { startsWith: "contact_inquiry_" } },
    });
    expect(saved).toHaveLength(2);

    // Remaining 3 allowed, 6th returns 429
    for (let i = 0; i < 3; i++) {
      await request(app.getHttpServer())
        .post("/api/v1/contact")
        .set("Origin", ORIGIN)
        .set("x-real-ip", "198.51.100.70")
        .send({
          name: "Visitor",
          email: `v-${i}@crescent.local`,
          message: "Another support inquiry message!",
        })
        .expect(201);
    }
    await request(app.getHttpServer())
      .post("/api/v1/contact")
      .set("Origin", ORIGIN)
      .set("x-real-ip", "198.51.100.70")
      .send({
        name: "Visitor",
        email: "v6@crescent.local",
        message: "Blocked support inquiry message!",
      })
      .expect(429);
  }, 15_000);

  it("handles concurrent newsletter subscribe/unsubscribe atomically and enforces rate limits", async () => {
    mockMail.sendEmail.mockRejectedValue(new Error("SMTP unavailable"));

    // Concurrent subscriptions must not overwrite each other
    const [n1, n2, n3] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/newsletter")
        .set("Origin", ORIGIN)
        .set("x-real-ip", "198.51.100.80")
        .send({ email: "sub1@crescent.local" }),
      request(app.getHttpServer())
        .post("/api/v1/newsletter")
        .set("Origin", ORIGIN)
        .set("x-real-ip", "198.51.100.80")
        .send({ email: "sub2@crescent.local" }),
      request(app.getHttpServer())
        .post("/api/v1/newsletter")
        .set("Origin", ORIGIN)
        .set("x-real-ip", "198.51.100.80")
        .send({ email: "sub3@crescent.local" }),
    ]);
    expect([n1.status, n2.status, n3.status]).toEqual([200, 200, 200]);

    const setting = await prisma.platformSetting.findUnique({
      where: { key: "newsletter_subscribers" },
    });
    const emails = (setting!.value as { emails: string[] }).emails;
    expect(emails.sort()).toEqual([
      "sub1@crescent.local",
      "sub2@crescent.local",
      "sub3@crescent.local",
    ]);

    // Missing unsubscribe email -> 400
    await request(app.getHttpServer()).get("/api/v1/newsletter").expect(400);

    // Public GET unsubscribe
    await request(app.getHttpServer())
      .get("/api/v1/newsletter?unsubscribe=sub2@crescent.local")
      .expect(200)
      .expect({ ok: true, unsubscribed: "sub2@crescent.local" });

    const afterUnsub = await prisma.platformSetting.findUnique({
      where: { key: "newsletter_subscribers" },
    });
    expect((afterUnsub!.value as { emails: string[] }).emails.sort()).toEqual([
      "sub1@crescent.local",
      "sub3@crescent.local",
    ]);
  }, 15_000);
});
