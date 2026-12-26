import "reflect-metadata";
import crypto from "node:crypto";
import cookieParser from "cookie-parser";
import {
  Controller,
  Get,
  UseGuards,
  type INestApplication,
} from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { AuthModule } from "../src/auth/auth.module";
import { PRISMA_CLIENT } from "../src/auth/auth.service";
import { Roles } from "../src/auth/decorators/roles.decorator";
import { JwtSessionGuard } from "../src/auth/guards/jwt-session.guard";
import { RolesGuard } from "../src/auth/guards/roles.guard";
import { RateLimitService } from "../src/auth/rate-limit.service";
import { MailService } from "../src/mail/mail.service";

@Controller("test-db-rbac")
class TestDbRbacController {
  @Get("admin-only")
  @UseGuards(JwtSessionGuard, RolesGuard)
  @Roles("ADMIN", "SUPER_ADMIN")
  adminOnly() {
    return { ok: true };
  }
}

const TEST_DB_URL = process.env.AUTH_TEST_DATABASE_URL;
const describeIfDb = TEST_DB_URL ? describe : describe.skip;

function extractCookie(res: request.Response): string {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const found = list.find((c) => c.startsWith("crescent_session="));
  if (!found) return "";
  return found.split(";")[0];
}

describeIfDb("NestJS AuthModule — Real PostgreSQL Integration (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let rateLimit: RateLimitService;
  const sentEmails: Array<{ to: string; subject: string; url?: string }> = [];
  const mockMail = {
    sendEmail: jest.fn(
      async (opts: { to: string; subject: string; cta?: { url: string } }) => {
        sentEmails.push({
          to: opts.to,
          subject: opts.subject,
          url: opts.cta?.url,
        });
        return { delivered: false, mode: "sandbox" as const };
      }
    ),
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
      controllers: [TestDbRbacController],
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

  beforeEach(async () => {
    rateLimit.clear();
    sentEmails.length = 0;
    await prisma.user.deleteMany({
      where: { email: { startsWith: "pg-" } },
    });
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.user.deleteMany({
        where: { email: { startsWith: "pg-" } },
      });
      await prisma.$disconnect();
    }
    if (app) {
      await app.close();
    }
  });

  it("persists registration, login sessions (masked IP), /me, and logout revocation in PostgreSQL", async () => {
    const regRes = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "198.51.100.42")
      .send({
        email: "pg-user@crescent.local",
        password: "Password123!",
        firstName: "Postgres",
        lastName: "User",
      })
      .expect(201);

    const dbUser = await prisma.user.findUnique({
      where: { email: "pg-user@crescent.local" },
    });
    expect(dbUser).not.toBeNull();
    expect(dbUser!.id).toBe(regRes.body.user.id);

    const loginRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "198.51.100.42")
      .send({ email: "pg-user@crescent.local", password: "Password123!" })
      .expect(200);
    const cookie = extractCookie(loginRes);

    const sessions = await prisma.session.findMany({
      where: { userId: dbUser!.id },
      orderBy: { createdAt: "desc" },
    });
    expect(sessions.length).toBe(2);
    expect(sessions[0].ipAddress).toBe("198.51.100.0");
    expect(sessions[0].revokedAt).toBeNull();

    const meRes = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Cookie", cookie)
      .expect(200);
    expect(meRes.body.user.email).toBe("pg-user@crescent.local");

    await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", cookie)
      .expect(200);

    const revokedSession = await prisma.session.findUnique({
      where: { id: sessions[0].id },
    });
    expect(revokedSession!.revokedAt).not.toBeNull();
    expect(revokedSession!.revokedReason).toBe("USER_LOGOUT");

    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Cookie", cookie)
      .expect(401)
      .expect({ user: null });
  }, 15_000);

  it("revokes all sessions on password change and enforces single-use + concurrent password reset in PostgreSQL", async () => {
    const regRes = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "198.51.100.50")
      .send({
        email: "pg-reset@crescent.local",
        password: "Password123!",
        firstName: "Reset",
        lastName: "Db",
      })
      .expect(201);
    const cookie1 = extractCookie(regRes);

    const login2 = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "198.51.100.50")
      .send({ email: "pg-reset@crescent.local", password: "Password123!" })
      .expect(200);
    const cookie2 = extractCookie(login2);

    await request(app.getHttpServer())
      .post("/api/v1/auth/change-password")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", cookie1)
      .send({
        currentPassword: "Password123!",
        newPassword: "ChangedPass123!",
      })
      .expect(200);

    const activeCount = await prisma.session.count({
      where: { userId: regRes.body.user.id, revokedAt: null },
    });
    expect(activeCount).toBe(0);

    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Cookie", cookie2)
      .expect(401);

    // Issue reset token & test concurrent PUT /forgot-password in real PostgreSQL $transaction
    await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "198.51.100.50")
      .send({ email: "pg-reset@crescent.local" })
      .expect(200);

    const resetEmail = sentEmails.find((e) =>
      e.subject.includes("Reset your Crescent password")
    );
    const rawToken = new URL(resetEmail!.url!).searchParams.get("token")!;
    const expectedHash = crypto
      .createHash("sha256")
      .update(rawToken)
      .digest("hex");

    const userWithToken = await prisma.user.findUnique({
      where: { id: regRes.body.user.id },
    });
    expect(userWithToken!.resetToken).toBe(expectedHash);

    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .put("/api/v1/auth/forgot-password")
      .set("Origin", "http://localhost:3000")
        .set("x-real-ip", "198.51.100.50")
        .send({ token: rawToken, password: "FinalReset123!" }),
      request(app.getHttpServer())
        .put("/api/v1/auth/forgot-password")
      .set("Origin", "http://localhost:3000")
        .set("x-real-ip", "198.51.100.50")
        .send({ token: rawToken, password: "FinalReset456!" }),
    ]);

    expect([r1.status, r2.status].sort()).toEqual([200, 400]);

    const afterReset = await prisma.user.findUnique({
      where: { id: regRes.body.user.id },
    });
    expect(afterReset!.resetToken).toBeNull();
    expect(afterReset!.resetTokenExpiry).toBeNull();
  }, 15_000);

  it("enforces cross-user session ownership, inactive user rejection, and immediate DB role changes", async () => {
    const u1Reg = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "198.51.100.60")
      .send({
        email: "pg-u1@crescent.local",
        password: "Password123!",
        firstName: "U1",
        lastName: "Db",
      })
      .expect(201);
    const cookie1 = extractCookie(u1Reg);

    const u2Reg = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "198.51.100.61")
      .send({
        email: "pg-u2@crescent.local",
        password: "Password123!",
        firstName: "U2",
        lastName: "Db",
      })
      .expect(201);
    const cookie2 = extractCookie(u2Reg);

    const u2Sess = await prisma.session.findFirst({
      where: { userId: u2Reg.body.user.id },
    });

    // Cross-user revocation rejected
    await request(app.getHttpServer())
      .delete(`/api/v1/auth/sessions?id=${encodeURIComponent(u2Sess!.id)}`)
      .set("Origin", "http://localhost:3000")
      .set("Cookie", cookie1)
      .expect(404);

    // Role change in PostgreSQL reflected immediately without re-issuing JWT
    await request(app.getHttpServer())
      .get("/api/v1/test-db-rbac/admin-only")
      .set("Cookie", cookie1)
      .expect(403);

    await prisma.user.update({
      where: { id: u1Reg.body.user.id },
      data: { role: "ADMIN" },
    });

    await request(app.getHttpServer())
      .get("/api/v1/test-db-rbac/admin-only")
      .set("Cookie", cookie1)
      .expect(200);

    // Inactive user rejected immediately on /me and /login
    await prisma.user.update({
      where: { id: u2Reg.body.user.id },
      data: { isActive: false },
    });
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Cookie", cookie2)
      .expect(401)
      .expect({ user: null });
    await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "198.51.100.61")
      .send({ email: "pg-u2@crescent.local", password: "Password123!" })
      .expect(403);
  }, 15_000);
});
