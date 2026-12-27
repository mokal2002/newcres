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

describeIfDb("Phase 3I.3 Admin Security (Users, Deletion Requests, Roles) — Real PostgreSQL (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;

  let customerCookie = "";
  let providerCookie = "";
  let staffCookie = "";
  let adminCookie = "";
  let superAdminCookie = "";

  let customerId = "";
  let adminId = "";
  let targetAdminId = "";
  let targetSuperId = "";

  async function cleanRows() {
    const users = await prisma.user.findMany({
      where: { email: { startsWith: "p3i3s-" } },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);
    if (userIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { adminId: { in: userIds } } });
      await prisma.accountDeletionRequest.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await prisma.rolePermission.deleteMany({ where: { role: "STAFF" } });
  }

  async function createUser(
    email: string,
    role: "CUSTOMER" | "PROVIDER" | "STAFF" | "ADMIN" | "SUPER_ADMIN",
    name: string
  ) {
    const reg = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", ORIGIN)
      .send({
        firstName: "P3I3S",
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

    const c = await createUser("p3i3s-cust@crescent.test", "CUSTOMER", "Cust");
    customerId = c.id;
    customerCookie = c.cookie;

    const p = await createUser("p3i3s-prov@crescent.test", "PROVIDER", "Prov");
    providerCookie = p.cookie;

    const s = await createUser("p3i3s-staff@crescent.test", "STAFF", "Staff");
    staffCookie = s.cookie;

    const a = await createUser("p3i3s-admin@crescent.test", "ADMIN", "Admin");
    adminId = a.id;
    adminCookie = a.cookie;

    const sa = await createUser("p3i3s-super@crescent.test", "SUPER_ADMIN", "Super");
    superAdminCookie = sa.cookie;

    targetAdminId = (await createUser("p3i3s-tadmin@crescent.test", "ADMIN", "TargetAdmin")).id;
    targetSuperId = (await createUser("p3i3s-tsuper@crescent.test", "SUPER_ADMIN", "TargetSuper")).id;
  });

  afterAll(async () => {
    await cleanRows();
    await prisma.$disconnect();
    await app.close();
  });

  it("enforces RBAC, OriginGuard, ADMIN vs SUPER_ADMIN rules, and session revocation on /admin/users", async () => {
    expect((await request(app.getHttpServer()).get("/api/v1/admin/users")).status).toBe(401);
    expect((await request(app.getHttpServer()).get("/api/v1/admin/users").set("Cookie", customerCookie)).status).toBe(403);
    expect((await request(app.getHttpServer()).get("/api/v1/admin/users").set("Cookie", providerCookie)).status).toBe(403);
    expect((await request(app.getHttpServer()).get("/api/v1/admin/users").set("Cookie", staffCookie)).status).toBe(403);

    const listRes = await request(app.getHttpServer())
      .get("/api/v1/admin/users?q=p3i3s-cust")
      .set("Cookie", adminCookie);
    expect(listRes.status).toBe(200);
    expect(listRes.body.users[0]?.passwordHash).toBeUndefined();

    // Missing Origin rejected
    expect(
      (
        await request(app.getHttpServer())
          .patch("/api/v1/admin/users")
          .set("Cookie", adminCookie)
          .send({ userId: customerId, isActive: false })
      ).status
    ).toBe(403);

    // Self-suspension blocked (409)
    expect(
      (
        await request(app.getHttpServer())
          .patch("/api/v1/admin/users")
          .set("Origin", ORIGIN)
          .set("Cookie", adminCookie)
          .send({ userId: adminId, isActive: false })
      ).status
    ).toBe(409);

    // ADMIN cannot change role or modify ADMIN/SUPER_ADMIN
    expect(
      (
        await request(app.getHttpServer())
          .patch("/api/v1/admin/users")
          .set("Origin", ORIGIN)
          .set("Cookie", adminCookie)
          .send({ userId: customerId, role: "PROVIDER" })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app.getHttpServer())
          .patch("/api/v1/admin/users")
          .set("Origin", ORIGIN)
          .set("Cookie", adminCookie)
          .send({ userId: targetAdminId, isActive: false })
      ).status
    ).toBe(403);

    // SUPER_ADMIN can downgrade an ADMIN -> CUSTOMER and sessions are revoked immediately
    const downgradeTarget = await createUser("p3i3s-downgrade@crescent.test", "ADMIN", "Downgrade");
    const rolePatch = await request(app.getHttpServer())
      .patch("/api/v1/admin/users")
      .set("Origin", ORIGIN)
      .set("Cookie", superAdminCookie)
      .send({ userId: downgradeTarget.id, role: "CUSTOMER" });
    expect(rolePatch.status).toBe(200);
    expect(rolePatch.body.user.role).toBe("CUSTOMER");

    // Existing JWT must immediately fail (401 because session revoked; or 403 if DB role checked)
    const staleAttempt = await request(app.getHttpServer())
      .get("/api/v1/admin/users")
      .set("Cookie", downgradeTarget.cookie);
    expect([401, 403]).toContain(staleAttempt.status);

    // AuditLog recorded
    expect(
      await prisma.auditLog.count({
        where: { entityType: "User", entityId: downgradeTarget.id, action: "UPDATE_USER" },
      })
    ).toBe(1);
  });

  it("enforces SUPER_ADMIN protection on ADMIN/SUPER_ADMIN deletion requests and revokes sessions", async () => {
    const custDel = await prisma.accountDeletionRequest.create({
      data: { userId: customerId, reason: "Closing customer account", status: "PENDING" },
    });
    const adminDel = await prisma.accountDeletionRequest.create({
      data: { userId: targetAdminId, reason: "Closing admin account", status: "PENDING" },
    });
    const superDel = await prisma.accountDeletionRequest.create({
      data: { userId: targetSuperId, reason: "Closing super account", status: "PENDING" },
    });

    // ADMIN can process customer deletion request
    const okCust = await request(app.getHttpServer())
      .patch("/api/v1/admin/deletion-requests")
      .set("Origin", ORIGIN)
      .set("Cookie", adminCookie)
      .send({ id: custDel.id, status: "APPROVED", reviewNotes: "Approved" });
    expect(okCust.status).toBe(200);
    expect((await prisma.user.findUnique({ where: { id: customerId } }))?.isActive).toBe(false);
    // Customer's existing session immediately rejected
    expect((await request(app.getHttpServer()).get("/api/v1/auth/me").set("Cookie", customerCookie)).status).toBe(401);

    // ADMIN CANNOT approve ADMIN or SUPER_ADMIN deletion requests
    expect(
      (
        await request(app.getHttpServer())
          .patch("/api/v1/admin/deletion-requests")
          .set("Origin", ORIGIN)
          .set("Cookie", adminCookie)
          .send({ id: adminDel.id, status: "APPROVED" })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app.getHttpServer())
          .patch("/api/v1/admin/deletion-requests")
          .set("Origin", ORIGIN)
          .set("Cookie", adminCookie)
          .send({ id: superDel.id, status: "COMPLETED" })
      ).status
    ).toBe(403);

    // SUPER_ADMIN CAN approve ADMIN deletion request
    const okAdmin = await request(app.getHttpServer())
      .patch("/api/v1/admin/deletion-requests")
      .set("Origin", ORIGIN)
      .set("Cookie", superAdminCookie)
      .send({ id: adminDel.id, status: "COMPLETED", reviewNotes: "Super admin approved" });
    expect(okAdmin.status).toBe(200);
    expect((await prisma.user.findUnique({ where: { id: targetAdminId } }))?.isActive).toBe(false);
  });

  it("enforces SUPER_ADMIN-only PATCH on /admin/roles", async () => {
    expect((await request(app.getHttpServer()).get("/api/v1/admin/roles").set("Cookie", adminCookie)).status).toBe(200);
    expect(
      (
        await request(app.getHttpServer())
          .patch("/api/v1/admin/roles")
          .set("Origin", ORIGIN)
          .set("Cookie", adminCookie)
          .send({ role: "STAFF", permissions: ["view_assigned_bookings"] })
      ).status
    ).toBe(403);

    expect(
      (
        await request(app.getHttpServer())
          .patch("/api/v1/admin/roles")
          .set("Origin", ORIGIN)
          .set("Cookie", superAdminCookie)
          .send({ role: "INVALID", permissions: [] })
      ).status
    ).toBe(400);

    const ok = await request(app.getHttpServer())
      .patch("/api/v1/admin/roles")
      .set("Origin", ORIGIN)
      .set("Cookie", superAdminCookie)
      .send({ role: "STAFF", permissions: ["view_assigned_bookings", "update_job_status"] });
    expect(ok.status).toBe(200);
    expect(
      await prisma.auditLog.count({
        where: { entityType: "RolePermission", entityId: "STAFF", action: "UPDATE_ROLE_PERMISSIONS" },
      })
    ).toBe(1);
  });
});
