import "reflect-metadata";
import cookieParser from "cookie-parser";
import * as OTPAuth from "otpauth";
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

function generateValidTotp(secretBase32: string): string {
  return new OTPAuth.TOTP({
    issuer: "Crescent",
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  }).generate();
}

describeIfDb("Phase 4D Admin & Super Admin TOTP 2FA — Real PostgreSQL (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;

  const pass = "Phase4dTotpPass!2026";
  let adminEmail = "";
  let adminId = "";
  let superAdminEmail = "";
  let superAdminId = "";
  let customerEmail = "";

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
    const bcrypt = await import("bcryptjs");
    const passwordHash = await bcrypt.hash(pass, 10);

    const admin = await prisma.user.create({
      data: {
        name: "P4D Admin",
        email: `p4d-admin-${ts}@test.local`,
        passwordHash,
        role: "ADMIN",
        isActive: true,
      },
    });
    adminEmail = admin.email;
    adminId = admin.id;

    const superAdmin = await prisma.user.create({
      data: {
        name: "P4D SuperAdmin",
        email: `p4d-super-${ts}@test.local`,
        passwordHash,
        role: "SUPER_ADMIN",
        isActive: true,
      },
    });
    superAdminEmail = superAdmin.email;
    superAdminId = superAdmin.id;

    const cust = await prisma.user.create({
      data: {
        name: "P4D Customer",
        email: `p4d-cust-${ts}@test.local`,
        passwordHash,
        role: "CUSTOMER",
        isActive: true,
      },
    });
    customerEmail = cust.email;
  });

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
  });

  it("preserves customer login without TOTP and enforces mandatory 2FA enrollment under TOTP_ENFORCEMENT_MODE=required", async () => {
    const custLogin = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: customerEmail, password: pass });
    expect(custLogin.status).toBe(200);
    expect(custLogin.body.requiresTwoFactor).toBeUndefined();
    expect(extractCookie(custLogin)).toContain("crescent_session=");

    const prevMode = process.env.TOTP_ENFORCEMENT_MODE;
    process.env.TOTP_ENFORCEMENT_MODE = "required";
    try {
      const admLogin = await request(app.getHttpServer())
        .post("/api/v1/auth/login")
        .set("Origin", ORIGIN)
        .send({ email: adminEmail, password: pass });
      expect(admLogin.status).toBe(200);
      expect(admLogin.body.requiresTwoFactorEnrollment).toBe(true);
      const admCookie = extractCookie(admLogin);

      const blockedOverview = await request(app.getHttpServer())
        .get("/api/v1/admin/overview")
        .set("Cookie", admCookie);
      expect(blockedOverview.status).toBe(403);
      expect(blockedOverview.body.code).toBe("TOTP_ENROLLMENT_REQUIRED");
    } finally {
      if (prevMode === undefined) delete process.env.TOTP_ENFORCEMENT_MODE;
      else process.env.TOTP_ENFORCEMENT_MODE = prevMode;
    }
  });

  it("completes ADMIN enrollment, enforces 2-stage login, blocks challenge tokens on /me, enforces replay & recovery single-use, and rate-limits failures", async () => {
    // 1. Initial login (unenrolled) -> setup & verify-setup
    const login1 = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: adminEmail, password: pass });
    const cookie1 = extractCookie(login1);

    const setupRes = await request(app.getHttpServer())
      .post("/api/v1/auth/2fa/setup")
      .set("Origin", ORIGIN)
      .set("Cookie", cookie1);
    expect(setupRes.status).toBe(200);
    expect(setupRes.body.qrCodeDataUrl).toContain("data:image/png;base64,");
    const secret = setupRes.body.manualEntryKey as string;

    // Customer cannot enroll in 2FA
    const custSetup = await request(app.getHttpServer())
      .post("/api/v1/auth/2fa/setup")
      .set("Origin", ORIGIN)
      .set(
        "Cookie",
        extractCookie(
          await request(app.getHttpServer())
            .post("/api/v1/auth/login")
            .set("Origin", ORIGIN)
            .send({ email: customerEmail, password: pass })
        )
      );
    expect(custSetup.status).toBe(403);

    const code1 = generateValidTotp(secret);
    const verifySetup = await request(app.getHttpServer())
      .post("/api/v1/auth/2fa/verify-setup")
      .set("Origin", ORIGIN)
      .set("Cookie", cookie1)
      .send({ code: code1 });
    expect(verifySetup.status).toBe(200);
    expect(verifySetup.body.enabled).toBe(true);
    expect(verifySetup.body.recoveryCodes).toHaveLength(8);
    const recoveryCodes = verifySetup.body.recoveryCodes as string[];

    // Logout all prior sessions so we can verify no session is created before 2FA
    await prisma.session.deleteMany({ where: { userId: adminId } });

    // 2. Two-stage login: password returns challengeToken and NO cookie/session
    const stage1 = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: adminEmail, password: pass });
    expect(stage1.status).toBe(200);
    expect(stage1.body.requiresTwoFactor).toBe(true);
    expect(typeof stage1.body.challengeToken).toBe("string");
    expect(extractCookie(stage1)).toBe("");

    const sessionsBeforeVerify = await prisma.session.count({ where: { userId: adminId } });
    expect(sessionsBeforeVerify).toBe(0);

    // Pre-auth challenge token cannot pass /auth/me or admin routes
    const meWithChallenge = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Cookie", `crescent_session=${stage1.body.challengeToken}`);
    expect(meWithChallenge.status).toBe(401);

    const adminWithChallenge = await request(app.getHttpServer())
      .get("/api/v1/admin/overview")
      .set("Cookie", `crescent_session=${stage1.body.challengeToken}`);
    expect(adminWithChallenge.status).toBe(401);

    // 3. Replay protection: reusing code1 (already used in verify-setup) is rejected
    const replayRes = await request(app.getHttpServer())
      .post("/api/v1/auth/2fa/login-verify")
      .set("Origin", ORIGIN)
      .send({ challengeToken: stage1.body.challengeToken, code: code1 });
    expect(replayRes.status).toBe(401);

    // 4. Recovery code single-use & reuse rejection
    const recOk = await request(app.getHttpServer())
      .post("/api/v1/auth/2fa/login-verify")
      .set("Origin", ORIGIN)
      .send({
        challengeToken: stage1.body.challengeToken,
        recoveryCode: recoveryCodes[0],
      });
    expect(recOk.status).toBe(200);
    expect(extractCookie(recOk)).toContain("crescent_session=");
    const sessionsAfterVerify = await prisma.session.count({ where: { userId: adminId } });
    expect(sessionsAfterVerify).toBe(1);

    // Reusing the same recovery code must fail
    const stage1b = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: adminEmail, password: pass });
    const recReuse = await request(app.getHttpServer())
      .post("/api/v1/auth/2fa/login-verify")
      .set("Origin", ORIGIN)
      .send({
        challengeToken: stage1b.body.challengeToken,
        recoveryCode: recoveryCodes[0],
      });
    expect(recReuse.status).toBe(401);

    // 5. Rate limiting on failed 2FA attempts (5 total attempts allowed -> 429 on 6th)
    for (let i = 0; i < 2; i++) {
      const failRes = await request(app.getHttpServer())
        .post("/api/v1/auth/2fa/login-verify")
        .set("Origin", ORIGIN)
        .send({ challengeToken: stage1b.body.challengeToken, code: "000000" });
      expect(failRes.status).toBe(401);
    }
    const rateLimited = await request(app.getHttpServer())
      .post("/api/v1/auth/2fa/login-verify")
      .set("Origin", ORIGIN)
      .send({ challengeToken: stage1b.body.challengeToken, code: "000000" });
    expect(rateLimited.status).toBe(429);
  });

  it("enforces recent 2FA on sensitive operations, supports step-up, and allows SUPER_ADMIN reset-2fa with session revocation & audit logs", async () => {
    // Enroll SUPER_ADMIN
    const saLogin = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: superAdminEmail, password: pass });
    const saCookie = extractCookie(saLogin);
    const saSetup = await request(app.getHttpServer())
      .post("/api/v1/auth/2fa/setup")
      .set("Origin", ORIGIN)
      .set("Cookie", saCookie);
    const saSecret = saSetup.body.manualEntryKey as string;
    const saVerify = await request(app.getHttpServer())
      .post("/api/v1/auth/2fa/verify-setup")
      .set("Origin", ORIGIN)
      .set("Cookie", saCookie)
      .send({ code: generateValidTotp(saSecret) });
    expect(saVerify.status).toBe(200);
    const saRecovery = saVerify.body.recoveryCodes as string[];

    // Make SUPER_ADMIN session's twoFactorVerifiedAt stale (> 30 mins ago)
    await prisma.session.updateMany({
      where: { userId: superAdminId },
      data: { twoFactorVerifiedAt: new Date(Date.now() - 31 * 60 * 1000) },
    });

    // Sensitive operation must reject with 403 TOTP_STEP_UP_REQUIRED
    const staleReset = await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${adminId}/reset-2fa`)
      .set("Origin", ORIGIN)
      .set("Cookie", saCookie);
    expect(staleReset.status).toBe(403);
    expect(staleReset.body.code).toBe("TOTP_STEP_UP_REQUIRED");

    // Step-up using recovery code refreshes twoFactorVerifiedAt
    const stepUp = await request(app.getHttpServer())
      .post("/api/v1/auth/2fa/step-up")
      .set("Origin", ORIGIN)
      .set("Cookie", saCookie)
      .send({ recoveryCode: saRecovery[0] });
    expect(stepUp.status).toBe(200);

    // Now SUPER_ADMIN can reset ADMIN's 2FA and revoke ADMIN's sessions
    const resetRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${adminId}/reset-2fa`)
      .set("Origin", ORIGIN)
      .set("Cookie", saCookie);
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.ok).toBe(true);

    const adminAfterReset = await prisma.user.findUniqueOrThrow({
      where: { id: adminId },
      select: { totpEnabled: true, totpSecretEncrypted: true },
    });
    expect(adminAfterReset.totpEnabled).toBe(false);
    expect(adminAfterReset.totpSecretEncrypted).toBeNull();

    const activeAdminSessions = await prisma.session.count({
      where: { userId: adminId, revokedAt: null },
    });
    expect(activeAdminSessions).toBe(0);

    // Audit logs recorded
    const auditActions = (
      await prisma.auditLog.findMany({
        where: {
          action: {
            in: [
              "TOTP_ENROLLED",
              "TOTP_LOGIN_FAILED",
              "RECOVERY_CODE_USED",
              "TOTP_RESET_BY_SUPER_ADMIN",
            ],
          },
        },
        select: { action: true },
      })
    ).map((a) => a.action);
    expect(auditActions).toContain("TOTP_ENROLLED");
    expect(auditActions).toContain("RECOVERY_CODE_USED");
    expect(auditActions).toContain("TOTP_RESET_BY_SUPER_ADMIN");
  });
});
