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

describeIfDb("Phase 3I.3 Admin Settings & System — Real PostgreSQL (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;

  let customerCookie = "";
  let adminCookie = "";
  let superAdminCookie = "";

  async function cleanRows() {
    const users = await prisma.user.findMany({
      where: { email: { startsWith: "p3i3y-" } },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);
    if (userIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { adminId: { in: userIds } } });
      await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await prisma.navigationMenu.deleteMany({ where: { label: { startsWith: "P3I3Y" } } });
    await prisma.platformSetting.deleteMany({
      where: {
        key: { in: ["p3i3y_ordinary", "plugin_p3i3y_test", "p3i3y_api_secret"] },
      },
    });
  }

  async function createUser(
    email: string,
    role: "CUSTOMER" | "ADMIN" | "SUPER_ADMIN",
    name: string
  ) {
    const reg = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", ORIGIN)
      .send({
        firstName: "P3I3Y",
        lastName: name,
        email,
        password: "Password123!",
        role: "CUSTOMER",
      });
    expect(reg.status).toBe(201);
    const id = reg.body.user.id as string;
    if (role !== "CUSTOMER") {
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

    customerCookie = (await createUser("p3i3y-cust@crescent.test", "CUSTOMER", "Cust")).cookie;
    adminCookie = (await createUser("p3i3y-admin@crescent.test", "ADMIN", "Admin")).cookie;
    superAdminCookie = (await createUser("p3i3y-super@crescent.test", "SUPER_ADMIN", "Super")).cookie;
  });

  afterAll(async () => {
    await cleanRows();
    await prisma.$disconnect();
    await app.close();
  });

  it("enforces settings authorization (commissionRate/plugin_* SUPER_ADMIN-only, secrets & newsletter protected)", async () => {
    await prisma.platformSetting.upsert({
      where: { key: "p3i3y_api_secret" },
      create: { key: "p3i3y_api_secret", value: { secret: "top-secret" } },
      update: { value: { secret: "top-secret" } },
    });

    expect((await request(app.getHttpServer()).get("/api/v1/admin/settings")).status).toBe(401);
    expect((await request(app.getHttpServer()).get("/api/v1/admin/settings").set("Cookie", customerCookie)).status).toBe(403);

    const getRes = await request(app.getHttpServer())
      .get("/api/v1/admin/settings")
      .set("Cookie", adminCookie);
    expect(getRes.status).toBe(200);
    expect(getRes.body.settings.newsletter_subscribers).toBeUndefined();
    expect(getRes.body.settings.p3i3y_api_secret).toBeUndefined();

    // ADMIN can update ordinary settings
    expect(
      (
        await request(app.getHttpServer())
          .put("/api/v1/admin/settings")
          .set("Origin", ORIGIN)
          .set("Cookie", adminCookie)
          .send({ p3i3y_ordinary: { enabled: true } })
      ).status
    ).toBe(200);

    // ADMIN CANNOT update commissionRate, plugin_*, or newsletter_subscribers
    expect(
      (
        await request(app.getHttpServer())
          .put("/api/v1/admin/settings")
          .set("Origin", ORIGIN)
          .set("Cookie", adminCookie)
          .send({ commissionRate: { rate: 15 } })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app.getHttpServer())
          .put("/api/v1/admin/settings")
          .set("Origin", ORIGIN)
          .set("Cookie", adminCookie)
          .send({ plugin_p3i3y_test: { enabled: true } })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app.getHttpServer())
          .put("/api/v1/admin/settings")
          .set("Origin", ORIGIN)
          .set("Cookie", superAdminCookie)
          .send({ newsletter_subscribers: { emails: [] } })
      ).status
    ).toBe(400);

    // SUPER_ADMIN CAN update commissionRate & plugin_*
    expect(
      (
        await request(app.getHttpServer())
          .put("/api/v1/admin/settings")
          .set("Origin", ORIGIN)
          .set("Cookie", superAdminCookie)
          .send({ commissionRate: { rate: 10 }, plugin_p3i3y_test: { enabled: false } })
      ).status
    ).toBe(200);
  });

  it("enforces /admin/system operations and SUPER_ADMIN restrictions", async () => {
    expect((await request(app.getHttpServer()).get("/api/v1/admin/system?kind=menus").set("Cookie", adminCookie)).status).toBe(200);
    expect((await request(app.getHttpServer()).get("/api/v1/admin/system?kind=sessions").set("Cookie", adminCookie)).status).toBe(200);
    expect((await request(app.getHttpServer()).get("/api/v1/admin/system?kind=plugins").set("Cookie", adminCookie)).status).toBe(200);

    // Menu create + patch + delete
    const menuRes = await request(app.getHttpServer())
      .post("/api/v1/admin/system")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ kind: "menu", label: "P3I3Y Link", href: "/services", location: "HEADER" });
    expect(menuRes.status).toBe(201);
    const menuId = menuRes.body.menu.id as string;

    expect(
      (
        await request(app.getHttpServer())
          .patch("/api/v1/admin/system")
          .set("Origin", ORIGIN)
          .set("Cookie", adminCookie)
          .send({ kind: "menu", id: menuId, isVisible: false })
      ).status
    ).toBe(200);

    expect(
      (
        await request(app.getHttpServer())
          .delete(`/api/v1/admin/system?id=${menuId}`)
          .set("Origin", ORIGIN)
          .set("Cookie", adminCookie)
      ).status
    ).toBe(200);

    // cleanup-sessions & plugin PATCH require SUPER_ADMIN
    expect(
      (
        await request(app.getHttpServer())
          .post("/api/v1/admin/system")
          .set("Origin", ORIGIN)
          .set("Cookie", adminCookie)
          .send({ kind: "cleanup-sessions" })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app.getHttpServer())
          .patch("/api/v1/admin/system")
          .set("Origin", ORIGIN)
          .set("Cookie", adminCookie)
          .send({ kind: "plugin", key: "plugin_p3i3y_test", enabled: true })
      ).status
    ).toBe(403);

    expect(
      (
        await request(app.getHttpServer())
          .post("/api/v1/admin/system")
          .set("Origin", ORIGIN)
          .set("Cookie", superAdminCookie)
          .send({ kind: "cleanup-sessions", limit: 10 })
      ).status
    ).toBe(200);
    expect(
      (
        await request(app.getHttpServer())
          .patch("/api/v1/admin/system")
          .set("Origin", ORIGIN)
          .set("Cookie", superAdminCookie)
          .send({ kind: "plugin", key: "plugin_p3i3y_test", enabled: true })
      ).status
    ).toBe(200);

    // Revalidate is dedicated to Next.js
    expect(
      (
        await request(app.getHttpServer())
          .post("/api/v1/admin/system")
          .set("Origin", ORIGIN)
          .set("Cookie", superAdminCookie)
          .send({ kind: "revalidate" })
      ).status
    ).toBe(400);
  });
});
