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
import { SignJWT } from "jose";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { AuthModule } from "../src/auth/auth.module";
import { PRISMA_CLIENT } from "../src/auth/auth.service";
import { Roles } from "../src/auth/decorators/roles.decorator";
import { JwtSessionGuard } from "../src/auth/guards/jwt-session.guard";
import { RolesGuard } from "../src/auth/guards/roles.guard";
import { RateLimitService } from "../src/auth/rate-limit.service";
import { MailService } from "../src/mail/mail.service";

interface InMemoryUser {
  id: string;
  email: string;
  passwordHash: string;
  name: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  role: "CUSTOMER" | "PROVIDER" | "STAFF" | "ADMIN" | "SUPER_ADMIN";
  businessName: string | null;
  avatarUrl: string | null;
  bio: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  payoutMethod: string | null;
  servicePinCodes: string[];
  isVerifiedProvider: boolean;
  isActive: boolean;
  employerId: string | null;
  verificationToken: string | null;
  emailVerified: Date | null;
  resetToken: string | null;
  resetTokenExpiry: Date | null;
}

interface InMemorySession {
  id: string;
  userId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  revokedReason: string | null;
  createdAt: Date;
  lastSeenAt: Date;
  userAgent: string | null;
  ipAddress: string | null;
}

@Controller("test-rbac")
class TestRbacController {
  @Get("admin-only")
  @UseGuards(JwtSessionGuard, RolesGuard)
  @Roles("ADMIN", "SUPER_ADMIN")
  adminOnly() {
    return { ok: true };
  }
}

interface PrismaSelect {
  [key: string]: boolean | { select?: PrismaSelect };
}

interface InMemoryPrismaDouble {
  users: Map<string, InMemoryUser>;
  sessions: Map<string, InMemorySession>;
  forceNextUserLookupError: boolean;
  user: {
    findUnique: (args: {
      where: { id?: string; email?: string };
      select?: PrismaSelect;
    }) => Promise<Record<string, unknown> | null>;
    findFirst: (args: {
      where: {
        resetToken?: string;
        resetTokenExpiry?: { gt?: Date };
        isActive?: boolean;
      };
      select?: PrismaSelect;
    }) => Promise<Record<string, unknown> | null>;
    create: (args: {
      data: Partial<InMemoryUser> & { email: string; passwordHash: string; name: string };
      select?: PrismaSelect;
    }) => Promise<Record<string, unknown>>;
    update: (args: {
      where: { id: string };
      data: Partial<InMemoryUser>;
      select?: PrismaSelect;
    }) => Promise<Record<string, unknown>>;
    updateMany: (args: {
      where: {
        id?: string;
        resetToken?: string;
        resetTokenExpiry?: { gt?: Date };
      };
      data: Partial<InMemoryUser>;
    }) => Promise<{ count: number }>;
  };
  session: {
    create: (args: {
      data: {
        userId: string;
        expiresAt: Date;
        userAgent?: string | null;
        ipAddress?: string | null;
      };
      select?: PrismaSelect;
    }) => Promise<Record<string, unknown>>;
    findUnique: (args: {
      where: { id: string };
      select?: PrismaSelect;
    }) => Promise<Record<string, unknown> | null>;
    findMany: (args: {
      where: {
        userId?: string;
        revokedAt?: Date | null;
        expiresAt?: { gt?: Date };
      };
      select?: PrismaSelect;
    }) => Promise<Array<Record<string, unknown>>>;
    updateMany: (args: {
      where: {
        id?: string | { not?: string };
        userId?: string;
        revokedAt?: Date | null;
      };
      data: Partial<InMemorySession>;
    }) => Promise<{ count: number }>;
  };
  $transaction: <T>(fn: (tx: InMemoryPrismaDouble) => Promise<T>) => Promise<T>;
}

function createInMemoryPrisma(): InMemoryPrismaDouble {
  const users = new Map<string, InMemoryUser>();
  const sessions = new Map<string, InMemorySession>();
  let seq = 1;

  function pickSelect(
    row: object,
    select?: PrismaSelect
  ): Record<string, unknown> {
    const record = row as Record<string, unknown>;
    if (!select) return { ...record };
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(select)) {
      if (v === true) out[k] = record[k];
    }
    return out;
  }

  const client: InMemoryPrismaDouble = {
    users,
    sessions,
    forceNextUserLookupError: false,
    user: {
      findUnique: async ({ where, select }) => {
        let found: InMemoryUser | undefined;
        if (where.id) found = users.get(where.id);
        if (where.email) {
          for (const u of users.values()) {
            if (u.email === where.email) {
              found = u;
              break;
            }
          }
        }
        return found ? pickSelect(found, select) : null;
      },
      findFirst: async ({ where, select }) => {
        for (const u of users.values()) {
          if (
            where.resetToken &&
            u.resetToken === where.resetToken &&
            (!where.resetTokenExpiry?.gt ||
              (u.resetTokenExpiry && u.resetTokenExpiry > where.resetTokenExpiry.gt)) &&
            (where.isActive === undefined || u.isActive === where.isActive)
          ) {
            return pickSelect(u, select);
          }
        }
        return null;
      },
      create: async ({ data, select }) => {
        const id = `usr_${seq++}`;
        const created: InMemoryUser = {
          id,
          email: data.email,
          passwordHash: data.passwordHash,
          name: data.name,
          firstName: data.firstName ?? null,
          lastName: data.lastName ?? null,
          phone: data.phone ?? null,
          role: data.role ?? "CUSTOMER",
          businessName: data.businessName ?? null,
          avatarUrl: null,
          bio: null,
          address: null,
          city: null,
          country: null,
          payoutMethod: null,
          servicePinCodes: [],
          isVerifiedProvider: false,
          isActive: true,
          employerId: null,
          verificationToken: data.verificationToken ?? null,
          emailVerified: data.emailVerified ?? null,
          resetToken: null,
          resetTokenExpiry: null,
        };
        users.set(id, created);
        return pickSelect(created, select);
      },
      update: async ({ where, data, select }) => {
        const existing = users.get(where.id);
        if (!existing) throw new Error("User not found");
        Object.assign(existing, data);
        return pickSelect(existing, select);
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const u of users.values()) {
          if (
            (!where.id || u.id === where.id) &&
            (!where.resetToken || u.resetToken === where.resetToken) &&
            (!where.resetTokenExpiry?.gt ||
              (u.resetTokenExpiry && u.resetTokenExpiry > where.resetTokenExpiry.gt))
          ) {
            Object.assign(u, data);
            count += 1;
          }
        }
        return { count };
      },
    },
    session: {
      create: async ({ data, select }) => {
        const id = `sess_${seq++}`;
        const now = new Date();
        const created: InMemorySession = {
          id,
          userId: data.userId,
          expiresAt: data.expiresAt,
          revokedAt: null,
          revokedReason: null,
          createdAt: now,
          lastSeenAt: now,
          userAgent: data.userAgent ?? null,
          ipAddress: data.ipAddress ?? null,
        };
        sessions.set(id, created);
        return pickSelect(created, select);
      },
      findUnique: async ({ where, select }) => {
        const s = sessions.get(where.id);
        if (!s) return null;
        const out = pickSelect(s, select);
        const userSelect =
          typeof select?.user === "object" ? select.user.select : undefined;
        if (userSelect) {
          const u = users.get(s.userId);
          out.user = u ? pickSelect(u, userSelect) : null;
        }
        return out;
      },
      findMany: async ({ where, select }) => {
        const list = [...sessions.values()]
          .filter(
            (s) =>
              (!where.userId || s.userId === where.userId) &&
              (where.revokedAt === undefined || s.revokedAt === where.revokedAt) &&
              (!where.expiresAt?.gt || s.expiresAt > where.expiresAt.gt)
          )
          .sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime());
        return list.map((s) => pickSelect(s, select));
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const s of sessions.values()) {
          const matchId = !where.id || s.id === where.id;
          const notId =
            typeof where.id === "object" ? where.id.not : undefined;
          const matchNotId = !notId || s.id !== notId;
          const matchUser = !where.userId || s.userId === where.userId;
          const matchRevoked =
            where.revokedAt === undefined || s.revokedAt === where.revokedAt;
          if (
            (typeof where.id === "string" ? matchId : matchNotId) &&
            matchUser &&
            matchRevoked
          ) {
            Object.assign(s, data);
            count += 1;
          }
        }
        return { count };
      },
    },
    $transaction: async <T>(fn: (tx: InMemoryPrismaDouble) => Promise<T>) =>
      fn(client),
  };

  return client;
}

let db: ReturnType<typeof createInMemoryPrisma>;

function extractCookie(res: request.Response): string {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const found = list.find((c) => c.startsWith("crescent_session="));
  if (!found) return "";
  return found.split(";")[0];
}

describe("NestJS AuthModule (e2e)", () => {
  let app: INestApplication;
  let rateLimit: RateLimitService;
  const sentEmails: Array<{ to: string; subject: string; url?: string }> = [];
  const mockMail = {
    sendEmail: jest.fn(async (opts: { to: string; subject: string; cta?: { url: string } }) => {
      sentEmails.push({ to: opts.to, subject: opts.subject, url: opts.cta?.url });
      return { delivered: false, mode: "sandbox" as const };
    }),
  };

  beforeAll(async () => {
    process.env.DATABASE_URL =
      process.env.DATABASE_URL ||
      "postgresql://postgres:postgres@localhost:5432/crescent_test";
    process.env.AUTH_SECRET = "test-crescent-auth-secret-at-least-32-chars!!";
    process.env.TRUST_PROXY_HEADERS = "true";

    db = createInMemoryPrisma();
    const origFindUnique = db.user.findUnique;
    db.user.findUnique = async (args) => {
      if (db.forceNextUserLookupError) {
        db.forceNextUserLookupError = false;
        throw new Error("Simulated sensitive database connection string leak");
      }
      return origFindUnique(args);
    };

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, AuthModule],
      controllers: [TestRbacController],
    })
      .overrideProvider(PRISMA_CLIENT)
      .useValue(db)
      .overrideProvider(MailService)
      .useValue(mockMail)
      .compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix("api/v1");
    await app.init();

    rateLimit = moduleRef.get(RateLimitService);
  });

  beforeEach(() => {
    rateLimit.clear();
    db.users.clear();
    db.sessions.clear();
    sentEmails.length = 0;
    db.forceNextUserLookupError = false;
  });

  afterAll(async () => {
    await app.close();
  });

  it("registers user, issues HttpOnly cookie, and rejects duplicate/invalid payloads", async () => {
    const bad = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.1")
      .send({ email: "bad", password: "123", firstName: "", lastName: "" })
      .expect(400);
    expect(bad.body.error).toBeDefined();

    const ok = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.1")
      .send({
        email: "Alice@Crescent.Local",
        password: "Password123!",
        firstName: "Alice",
        lastName: "Tester",
        role: "CUSTOMER",
      })
      .expect(201);

    expect(ok.body.user.email).toBe("alice@crescent.local");
    expect(ok.body.user.role).toBe("CUSTOMER");
    const rawCookie = (ok.headers["set-cookie"] as unknown as string[])[0];
    expect(rawCookie).toContain("crescent_session=");
    expect(rawCookie).toContain("HttpOnly");
    expect(rawCookie).toContain("SameSite=Lax");
    expect(rawCookie).toContain("Path=/");
    expect(sentEmails.some((e) => e.to === "alice@crescent.local")).toBe(true);

    const dup = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.1")
      .send({
        email: "alice@crescent.local",
        password: "Password123!",
        firstName: "Alice",
        lastName: "Tester",
      })
      .expect(409);
    expect(dup.body.error).toBe("An account with this email already exists.");
  });

  it("returns 200 { user } for valid session and 401 { user: null } for missing/invalid/revoked/expired/mismatch", async () => {
    await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.2")
      .send({
        email: "bob@crescent.local",
        password: "Password123!",
        firstName: "Bob",
        lastName: "User",
      })
      .expect(201);

    const loginRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.2")
      .send({ email: "bob@crescent.local", password: "Password123!" })
      .expect(200);
    const cookie = extractCookie(loginRes);

    // Valid
    const meOk = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Cookie", cookie)
      .expect(200);
    expect(meOk.body.user.email).toBe("bob@crescent.local");

    // Missing cookie -> exact 401 { user: null }
    const meMissing = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .expect(401);
    expect(meMissing.body).toEqual({ user: null });

    // Malformed / wrong-secret JWT -> 401 { user: null }
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Cookie", "crescent_session=not.a.valid.jwt")
      .expect(401)
      .expect({ user: null });

    const allSessions = [...db.sessions.values()];
    const session = allSessions[allSessions.length - 1];

    // Wrong-secret JWT signature -> 401 { user: null }
    const wrongSecretJwt = await new SignJWT({
      email: "bob@crescent.local",
      role: "CUSTOMER",
      name: "Bob User",
      sid: session.id,
    })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(session.userId)
      .setExpirationTime("7d")
      .sign(new TextEncoder().encode("wrong-secret-key-at-least-32-chars-long!"));

    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Cookie", `crescent_session=${wrongSecretJwt}`)
      .expect(401)
      .expect({ user: null });

    // Expired JWT -> 401 { user: null }
    const expiredJwt = await new SignJWT({
      email: "bob@crescent.local",
      role: "CUSTOMER",
      name: "Bob User",
      sid: session.id,
    })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(session.userId)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(new TextEncoder().encode(process.env.AUTH_SECRET));

    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Cookie", `crescent_session=${expiredJwt}`)
      .expect(401)
      .expect({ user: null });

    // sid/sub mismatch -> 401 { user: null }
    const mismatchJwt = await new SignJWT({
      email: "bob@crescent.local",
      role: "CUSTOMER",
      name: "Bob User",
      sid: session.id,
    })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("usr_wrong_subject")
      .sign(new TextEncoder().encode(process.env.AUTH_SECRET));

    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Cookie", `crescent_session=${mismatchJwt}`)
      .expect(401)
      .expect({ user: null });

    // Expired DB session -> 401 { user: null }
    const origExpiresAt = session.expiresAt;
    session.expiresAt = new Date(Date.now() - 1000);
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Cookie", cookie)
      .expect(401)
      .expect({ user: null });
    session.expiresAt = origExpiresAt;

    // Inactive user -> 401 on /me and 403 on /login
    const bobUser = db.users.get(session.userId)!;
    bobUser.isActive = false;
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Cookie", cookie)
      .expect(401)
      .expect({ user: null });
    await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.2")
      .send({ email: "bob@crescent.local", password: "Password123!" })
      .expect(403);
    bobUser.isActive = true;

    // External DB revocation (simulating Next.js admin/staff route) takes effect immediately
    session.revokedAt = new Date();
    session.revokedReason = "ACCOUNT_SUSPENDED";
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Cookie", cookie)
      .expect(401)
      .expect({ user: null });
  });

  it("authorizes roles from PostgreSQL rather than stale JWT claims", async () => {
    const reg = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.3")
      .send({
        email: "rbac@crescent.local",
        password: "Password123!",
        firstName: "Rbac",
        lastName: "User",
      })
      .expect(201);
    const cookie = extractCookie(reg);

    // Initially CUSTOMER -> 403
    await request(app.getHttpServer())
      .get("/api/v1/test-rbac/admin-only")
      .set("Cookie", cookie)
      .expect(403);

    // Promote to ADMIN in DB without re-issuing JWT
    const user = [...db.users.values()][0];
    user.role = "ADMIN";

    await request(app.getHttpServer())
      .get("/api/v1/test-rbac/admin-only")
      .set("Cookie", cookie)
      .expect(200);

    // Demote back to CUSTOMER -> immediately blocked
    user.role = "CUSTOMER";
    await request(app.getHttpServer())
      .get("/api/v1/test-rbac/admin-only")
      .set("Cookie", cookie)
      .expect(403);
  });

  it("supports profile PIN normalization, password change revocation, and session management", async () => {
    const reg = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.4")
      .send({
        email: "prof@crescent.local",
        password: "Password123!",
        firstName: "Old",
        lastName: "Name",
      })
      .expect(201);
    const cookie1 = extractCookie(reg);

    const login2 = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.4")
      .send({ email: "prof@crescent.local", password: "Password123!" })
      .expect(200);
    const cookie2 = extractCookie(login2);

    // Invalid PIN rejected
    await request(app.getHttpServer())
      .patch("/api/v1/auth/me")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", cookie1)
      .send({ servicePinCodes: ["012345"] })
      .expect(400);

    // Valid PIN normalized & name recomputed
    const patchRes = await request(app.getHttpServer())
      .patch("/api/v1/auth/me")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", cookie1)
      .send({
        firstName: "New",
        servicePinCodes: ["400001", "400001", "411001"],
      })
      .expect(200);
    expect(patchRes.body.user.name).toBe("New Name");
    expect(patchRes.body.user.servicePinCodes).toEqual(["400001", "411001"]);

    // List sessions shows 2 active sessions, 1 isCurrent
    const sessList = await request(app.getHttpServer())
      .get("/api/v1/auth/sessions")
      .set("Cookie", cookie1)
      .expect(200);
    expect(sessList.body.sessions).toHaveLength(2);
    expect(
      (sessList.body.sessions as Array<{ isCurrent: boolean }>).filter(
        (s) => s.isCurrent
      )
    ).toHaveLength(1);

    // Ownership check on DELETE /sessions?id=unknown -> 404
    await request(app.getHttpServer())
      .delete("/api/v1/auth/sessions?id=nonexistent_sess")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", cookie1)
      .expect(404);

    // Revoke other sessions -> keeps cookie1 valid, revokes cookie2
    const delOthers = await request(app.getHttpServer())
      .delete("/api/v1/auth/sessions?scope=others")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", cookie1)
      .expect(200);
    expect(delOthers.body).toEqual({ ok: true, revokedCount: 1 });
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Cookie", cookie2)
      .expect(401)
      .expect({ user: null });
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Cookie", cookie1)
      .expect(200);

    // Change password with wrong current password -> 400
    await request(app.getHttpServer())
      .post("/api/v1/auth/change-password")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", cookie1)
      .send({ currentPassword: "wrong", newPassword: "NewPassword123!" })
      .expect(400);

    // Change password -> revokes all sessions & clears cookie
    const chgRes = await request(app.getHttpServer())
      .post("/api/v1/auth/change-password")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", cookie1)
      .send({
        currentPassword: "Password123!",
        newPassword: "NewPassword123!",
      })
      .expect(200);
    expect(chgRes.body).toEqual({ ok: true });

    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Cookie", cookie2)
      .expect(401)
      .expect({ user: null });
  });

  it("handles forgot-password generic responses, hashed single-use reset tokens, and logout", async () => {
    await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.5")
      .send({
        email: "reset@crescent.local",
        password: "Password123!",
        firstName: "Reset",
        lastName: "User",
      })
      .expect(201);

    // Nonexistent email returns identical generic message
    const unknownRes = await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.5")
      .send({ email: "nobody@crescent.local" })
      .expect(200);
    expect(unknownRes.body.message).toBe(
      "If an account exists for that email, a password reset link has been sent."
    );

    // Existing email sends link and stores SHA-256 hash (not raw token)
    await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.5")
      .send({ email: "reset@crescent.local" })
      .expect(200);

    const resetEmail = sentEmails.find((e) =>
      e.subject.includes("Reset your Crescent password")
    );
    expect(resetEmail?.url).toContain("/reset-password?token=");
    const rawToken = new URL(resetEmail!.url!).searchParams.get("token")!;
    const expectedHash = crypto
      .createHash("sha256")
      .update(rawToken)
      .digest("hex");
    const dbUser = [...db.users.values()].find(
      (u) => u.email === "reset@crescent.local"
    )!;
    expect(dbUser.resetToken).toBe(expectedHash);

    // Complete reset once -> 200
    await request(app.getHttpServer())
      .put("/api/v1/auth/forgot-password")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.5")
      .send({ token: rawToken, password: "BrandNewPassword123!" })
      .expect(200);

    // Replay same token -> 400
    await request(app.getHttpServer())
      .put("/api/v1/auth/forgot-password")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.5")
      .send({ token: rawToken, password: "AnotherPassword123!" })
      .expect(400);

    // Login with new password then logout
    const loginRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.5")
      .send({ email: "reset@crescent.local", password: "BrandNewPassword123!" })
      .expect(200);
    const cookie = extractCookie(loginRes);

    await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", cookie)
      .expect(200)
      .expect({ ok: true });

    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Cookie", cookie)
      .expect(401)
      .expect({ user: null });
  });

  it("releases rate-limit slot and hides internal error details on unexpected DB failure, and rejects unknown IP in production", async () => {
    db.forceNextUserLookupError = true;
    const errRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.6")
      .send({ email: "crash@crescent.local", password: "Password123!" })
      .expect(500);
    expect(errRes.body).toEqual({ error: "Login failed" });
    expect(rateLimit.getLoginBucket("crash@crescent.local", "203.0.113.6").acct).toBeUndefined();

    const prevEnv = process.env.NODE_ENV;
    const prevCors = process.env.CORS_ORIGIN;
    try {
      process.env.NODE_ENV = "production";
      process.env.CORS_ORIGIN = "https://crescent.local";
      await request(app.getHttpServer())
        .post("/api/v1/auth/login")
        .set("Origin", "https://crescent.local")
        .send({ email: "prod@crescent.local", password: "Password123!" })
        .expect(403)
        .expect({ error: "Client IP could not be verified." });

      const prodReg = await request(app.getHttpServer())
        .post("/api/v1/auth/register")
        .set("Origin", "https://crescent.local")
        .set("x-real-ip", "203.0.113.9")
        .send({
          email: "prodok@crescent.local",
          password: "Password123!",
          firstName: "Prod",
          lastName: "User",
        })
        .expect(201);
      const prodRawCookie = (prodReg.headers["set-cookie"] as unknown as string[])[0];
      expect(prodRawCookie).toContain("Secure");
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevCors === undefined) {
        delete process.env.CORS_ORIGIN;
      } else {
        process.env.CORS_ORIGIN = prevCors;
      }
    }

    // Login rate-limit: 5 failures return 401, 6th returns 429 with Retry-After
    for (let i = 0; i < 5; i++) {
      await request(app.getHttpServer())
        .post("/api/v1/auth/login")
      .set("Origin", "http://localhost:3000")
        .set("x-real-ip", "203.0.113.77")
        .send({ email: "rl@crescent.local", password: "wrong" })
        .expect(401);
    }
    const rlBlocked = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.77")
      .send({ email: "rl@crescent.local", password: "wrong" })
      .expect(429);
    expect(rlBlocked.headers["retry-after"]).toBeDefined();
  });

  it("enforces cross-user session ownership and scope=all cookie clearing", async () => {
    const reg1 = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.11")
      .send({
        email: "u1@crescent.local",
        password: "Password123!",
        firstName: "User",
        lastName: "One",
      })
      .expect(201);
    const cookie1 = extractCookie(reg1);

    const reg2 = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.12")
      .send({
        email: "u2@crescent.local",
        password: "Password123!",
        firstName: "User",
        lastName: "Two",
      })
      .expect(201);
    const cookie2 = extractCookie(reg2);

    const u2Sessions = await request(app.getHttpServer())
      .get("/api/v1/auth/sessions")
      .set("Cookie", cookie2)
      .expect(200);
    const u2SessionId = u2Sessions.body.currentSessionId as string;

    // User 1 cannot revoke User 2's actual session
    await request(app.getHttpServer())
      .delete(`/api/v1/auth/sessions?id=${encodeURIComponent(u2SessionId)}`)
      .set("Origin", "http://localhost:3000")
      .set("Cookie", cookie1)
      .expect(404);

    // User 2's session remains active
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Cookie", cookie2)
      .expect(200);

    // User 1 revokes all own sessions -> cookie cleared
    const delAll = await request(app.getHttpServer())
      .delete("/api/v1/auth/sessions?scope=all")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", cookie1)
      .expect(200);
    expect(delAll.body.ok).toBe(true);
    const clearedHeader = (delAll.headers["set-cookie"] as unknown as string[])[0];
    expect(clearedHeader).toContain("crescent_session=;");
  });

  it("handles concurrent password-reset requests atomically and tolerates email failures", async () => {
    mockMail.sendEmail.mockRejectedValueOnce(new Error("SMTP connection refused"));
    await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.13")
      .send({
        email: "concurrent@crescent.local",
        password: "Password123!",
        firstName: "Conc",
        lastName: "User",
      })
      .expect(201);

    await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.13")
      .send({ email: "concurrent@crescent.local" })
      .expect(200);

    const resetEmail = sentEmails.find((e) =>
      e.subject.includes("Reset your Crescent password")
    );
    const rawToken = new URL(resetEmail!.url!).searchParams.get("token")!;

    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .put("/api/v1/auth/forgot-password")
      .set("Origin", "http://localhost:3000")
        .set("x-real-ip", "203.0.113.13")
        .send({ token: rawToken, password: "NewPassword111!" }),
      request(app.getHttpServer())
        .put("/api/v1/auth/forgot-password")
      .set("Origin", "http://localhost:3000")
        .set("x-real-ip", "203.0.113.13")
        .send({ token: rawToken, password: "NewPassword222!" }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 400]);

    // Mail failure on forgot-password still returns generic 200
    mockMail.sendEmail.mockRejectedValueOnce(new Error("SMTP down"));
    const forgotErr = await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.14")
      .send({ email: "concurrent@crescent.local" })
      .expect(200);
    expect(forgotErr.body.message).toBe(
      "If an account exists for that email, a password reset link has been sent."
    );
  });

  it("enforces HTTP rate limits for register, forgot-password, reset-password, and login pre-JSON", async () => {
    // Register IP limit: 10 allowed, 11th -> 429
    for (let i = 0; i < 10; i++) {
      await request(app.getHttpServer())
        .post("/api/v1/auth/register")
      .set("Origin", "http://localhost:3000")
        .set("x-real-ip", "203.0.113.80")
        .send({
          email: `reg-${i}@crescent.local`,
          password: "Password123!",
          firstName: "R",
          lastName: `${i}`,
        })
        .expect(201);
    }
    await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.80")
      .send({
        email: "reg-11@crescent.local",
        password: "Password123!",
        firstName: "R",
        lastName: "11",
      })
      .expect(429);

    // Forgot-password IP limit: 5 allowed, 6th -> 429
    for (let i = 0; i < 5; i++) {
      await request(app.getHttpServer())
        .post("/api/v1/auth/forgot-password")
      .set("Origin", "http://localhost:3000")
        .set("x-real-ip", "203.0.113.81")
        .send({ email: `fp-${i}@crescent.local` })
        .expect(200);
    }
    await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.81")
      .send({ email: "fp-6@crescent.local" })
      .expect(429);

    // Reset-password IP limit: 10 allowed, 11th -> 429
    for (let i = 0; i < 10; i++) {
      await request(app.getHttpServer())
        .put("/api/v1/auth/forgot-password")
      .set("Origin", "http://localhost:3000")
        .set("x-real-ip", "203.0.113.82")
        .send({ token: "invalid-token-value-12345", password: "Password123!" })
        .expect(400);
    }
    await request(app.getHttpServer())
      .put("/api/v1/auth/forgot-password")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.82")
      .send({ token: "invalid-token-value-12345", password: "Password123!" })
      .expect(429);

    // Login pre-JSON IP limit: 100 allowed, 101st -> 429
    for (let i = 0; i < 100; i++) {
      await request(app.getHttpServer())
        .post("/api/v1/auth/login")
      .set("Origin", "http://localhost:3000")
        .set("x-real-ip", "203.0.113.83")
        .send({ email: "bad", password: "" })
        .expect(400);
    }
    const preJsonBlocked = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", "http://localhost:3000")
      .set("x-real-ip", "203.0.113.83")
      .send({ email: "bad", password: "" })
      .expect(429);
    expect(preJsonBlocked.headers["retry-after"]).toBeDefined();
  }, 30_000);

  it("enforces Origin/Referer CSRF protection and returns clean { error } on malformed JSON", async () => {
    // Missing both Origin and Referer rejected on mutation
    await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .expect(403)
      .expect({ error: "Missing request origin." });

    // Safe GET method is not restricted by OriginGuard even with untrusted/missing Origin
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Origin", "https://evil.example")
      .expect(401)
      .expect({ user: null });

    // Untrusted Origin rejected
    await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .set("Origin", "https://evil.example")
      .expect(403)
      .expect({ error: "Untrusted request origin." });

    // Origin: null rejected
    await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .set("Origin", "null")
      .expect(403)
      .expect({ error: "Untrusted request origin." });

    // Trusted Origin allowed
    await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .set("Origin", "http://localhost:3000")
      .expect(200)
      .expect({ ok: true });

    // Absent Origin + untrusted Referer rejected
    await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .set("Referer", "https://evil.example/csrf")
      .expect(403)
      .expect({ error: "Untrusted request referer." });

    // Absent Origin + trusted Referer allowed
    await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .set("Referer", "http://localhost:3000/dashboard")
      .expect(200)
      .expect({ ok: true });

    // Malformed JSON returns { error } without parser internals
    const badJson = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", "http://localhost:3000")
      .set("Content-Type", "application/json")
      .send("{bad json")
      .expect(400);
    expect(badJson.body).toEqual({ error: "Invalid JSON request body." });
  });
});
