import "reflect-metadata";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import cookieParser from "cookie-parser";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { AuthModule } from "../src/auth/auth.module";
import { PRISMA_CLIENT } from "../src/auth/auth.service";
import { saveUploadedBuffer } from "../src/common/storage";

const TEST_DB_URL = process.env.AUTH_TEST_DATABASE_URL;
const describeIfDb = TEST_DB_URL ? describe : describe.skip;
const ORIGIN = "http://localhost:3000";

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52,
]);
const VALID_PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n", "utf8");

function extractCookie(res: request.Response): string {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const found = list.find((c) => c.startsWith("crescent_session="));
  return found ? found.split(";")[0] : "";
}

describeIfDb("Phase 3G UploadsModule — Real PostgreSQL & Filesystem (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let tempUploadDir: string;

  async function cleanPhase3gRows() {
    await prisma.verificationRequest.deleteMany({
      where: { user: { email: { startsWith: "p3g-" } } },
    });
    await prisma.user.deleteMany({
      where: { email: { startsWith: "p3g-" } },
    });
  }

  beforeAll(async () => {
    tempUploadDir = await mkdtemp(path.join(os.tmpdir(), "crescent-p3g-"));
    process.env.UPLOAD_DIR = tempUploadDir;
    process.env.UPLOAD_MAX_SIZE_MB = "1";
    process.env.DATABASE_URL = TEST_DB_URL;
    process.env.AUTH_SECRET =
      process.env.AUTH_SECRET || "test-crescent-auth-secret-at-least-32-chars!!";
    process.env.TRUST_PROXY_HEADERS = "true";

    prisma = new PrismaClient({
      datasources: { db: { url: TEST_DB_URL } },
    });
    await prisma.$connect();
    await cleanPhase3gRows();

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
    delete process.env.UPLOAD_DIR;
    delete process.env.UPLOAD_MAX_SIZE_MB;
    if (prisma) {
      await cleanPhase3gRows();
      await prisma.$disconnect();
    }
    if (app) {
      await app.close();
    }
    if (tempUploadDir) {
      await rm(tempUploadDir, { recursive: true, force: true });
    }
  });

  async function registerAndLogin(
    prefix: string,
    role: "CUSTOMER" | "PROVIDER" = "CUSTOMER"
  ) {
    const email = `p3g-${prefix}-${Date.now()}-${Math.random()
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
    };
  }

  it("enforces upload validation, security headers, private KYC access, and rate limiting", async () => {
    const cust = await registerAndLogin("cust", "CUSTOMER");
    const prov1 = await registerAndLogin("prov1", "PROVIDER");
    const prov2 = await registerAndLogin("prov2", "PROVIDER");
    const staff = await registerAndLogin("staff", "CUSTOMER");
    const admin = await registerAndLogin("admin", "CUSTOMER");
    const superAdmin = await registerAndLogin("sadmin", "CUSTOMER");

    await prisma.user.update({ where: { id: staff.user.id }, data: { role: "STAFF" } });
    await prisma.user.update({ where: { id: admin.user.id }, data: { role: "ADMIN" } });
    await prisma.user.update({
      where: { id: superAdmin.user.id },
      data: { role: "SUPER_ADMIN" },
    });

    // Unauthenticated & OriginGuard
    await request(app.getHttpServer())
      .post("/api/v1/upload")
      .set("Origin", ORIGIN)
      .expect(401);

    await request(app.getHttpServer())
      .post("/api/v1/upload")
      .set("Cookie", prov1.cookie)
      .expect(403);

    // Missing file -> 400
    await request(app.getHttpServer())
      .post("/api/v1/upload")
      .set("Cookie", prov1.cookie)
      .set("Origin", ORIGIN)
      .field("folder", "services")
      .expect(400);

    // Empty file -> 400
    await request(app.getHttpServer())
      .post("/api/v1/upload")
      .set("Cookie", prov1.cookie)
      .set("Origin", ORIGIN)
      .field("folder", "services")
      .attach("file", Buffer.alloc(0), {
        filename: "empty.png",
        contentType: "image/png",
      })
      .expect(400);

    // Oversized file (> 1MB test limit) -> 400
    const oversized = Buffer.concat([VALID_PNG, Buffer.alloc(1024 * 1024 + 50)]);
    await request(app.getHttpServer())
      .post("/api/v1/upload")
      .set("Cookie", prov1.cookie)
      .set("Origin", ORIGIN)
      .field("folder", "services")
      .attach("file", oversized, {
        filename: "big.png",
        contentType: "image/png",
      })
      .expect(400);

    // Invalid signature -> 400
    await request(app.getHttpServer())
      .post("/api/v1/upload")
      .set("Cookie", prov1.cookie)
      .set("Origin", ORIGIN)
      .field("folder", "services")
      .attach("file", Buffer.from("not-an-image-at-all"), {
        filename: "bad.png",
        contentType: "image/png",
      })
      .expect(400);

    // HTML/polyglot disguised as PNG -> 400
    await request(app.getHttpServer())
      .post("/api/v1/upload")
      .set("Cookie", prov1.cookie)
      .set("Origin", ORIGIN)
      .field("folder", "services")
      .attach("file", Buffer.from("<html><script>alert(1)</script></html>"), {
        filename: "xss.png",
        contentType: "image/png",
      })
      .expect(400);

    // MIME/signature mismatch -> 400
    await request(app.getHttpServer())
      .post("/api/v1/upload")
      .set("Cookie", prov1.cookie)
      .set("Origin", ORIGIN)
      .field("folder", "services")
      .attach("file", VALID_PNG, {
        filename: "mismatch.jpg",
        contentType: "image/jpeg",
      })
      .expect(400);

    // Invalid folder / traversal -> 400
    await request(app.getHttpServer())
      .post("/api/v1/upload")
      .set("Cookie", prov1.cookie)
      .set("Origin", ORIGIN)
      .field("folder", "../etc")
      .attach("file", VALID_PNG, {
        filename: "ok.png",
        contentType: "image/png",
      })
      .expect(400);

    // Customer cannot upload to verifications -> 403
    await request(app.getHttpServer())
      .post("/api/v1/upload")
      .set("Cookie", cust.cookie)
      .set("Origin", ORIGIN)
      .field("folder", "verifications")
      .attach("file", VALID_PDF, {
        filename: "kyc.pdf",
        contentType: "application/pdf",
      })
      .expect(403);

    // Valid public upload -> 201 + public download with immutable cache
    const pubUp = await request(app.getHttpServer())
      .post("/api/v1/upload")
      .set("Cookie", prov1.cookie)
      .set("Origin", ORIGIN)
      .field("folder", "services")
      .attach("file", VALID_PNG, {
        filename: "my-service.png",
        contentType: "image/png",
      })
      .expect(201);
    const pubUrl = pubUp.body.file.url as string;
    const pubV1Path = pubUrl.replace(/^\/api/, "/api/v1");
    expect(pubUp.body.file.mimeType).toBe("image/png");

    const pubDl = await request(app.getHttpServer()).get(pubV1Path).expect(200);
    expect(pubDl.headers["cache-control"]).toBe(
      "public, max-age=31536000, immutable"
    );
    expect(pubDl.headers["x-content-type-options"]).toBe("nosniff");
    expect(pubDl.headers["content-security-policy"]).toBe("default-src 'none'");
    expect(pubDl.headers["cross-origin-resource-policy"]).toBe("same-origin");

    // Missing / invalid / traversal / sidecar downloads -> 404
    await request(app.getHttpServer())
      .get("/api/v1/uploads/services/999-missing.png")
      .expect(404);
    await request(app.getHttpServer())
      .get("/api/v1/uploads/services/only-one")
      .expect(404);
    await request(app.getHttpServer())
      .get("/api/v1/uploads/verifications/123-abc.pdf.meta.json")
      .expect(404);

    // Valid private verification upload -> 201 + .meta.json created
    const kycUp = await request(app.getHttpServer())
      .post("/api/v1/upload")
      .set("Cookie", prov1.cookie)
      .set("Origin", ORIGIN)
      .field("folder", "verifications")
      .attach("file", VALID_PDF, {
        filename: "license.pdf",
        contentType: "application/pdf",
      })
      .expect(201);
    const kycUrl = kycUp.body.file.url as string;
    const kycFilename = kycUp.body.file.filename as string;
    const kycV1Path = kycUrl.replace(/^\/api/, "/api/v1");
    const kycDiskPath = path.join(tempUploadDir, "verifications", kycFilename);
    expect(existsSync(kycDiskPath)).toBe(true);
    const metaJson = JSON.parse(
      await readFile(`${kycDiskPath}.meta.json`, "utf8")
    ) as { ownerId: string };
    expect(metaJson.ownerId).toBe(prov1.user.id);

    // Private KYC access matrix
    await request(app.getHttpServer()).get(kycV1Path).expect(401);
    await request(app.getHttpServer())
      .get(kycV1Path)
      .set("Cookie", prov2.cookie)
      .expect(403);
    await request(app.getHttpServer())
      .get(kycV1Path)
      .set("Cookie", cust.cookie)
      .expect(403);
    await request(app.getHttpServer())
      .get(kycV1Path)
      .set("Cookie", staff.cookie)
      .expect(403);

    const ownerDl = await request(app.getHttpServer())
      .get(kycV1Path)
      .set("Cookie", prov1.cookie)
      .expect(200);
    expect(ownerDl.headers["cache-control"]).toBe("private, no-store");
    expect(ownerDl.headers["content-disposition"]).toContain("attachment;");

    await request(app.getHttpServer())
      .get(kycV1Path)
      .set("Cookie", admin.cookie)
      .expect(200);
    await request(app.getHttpServer())
      .get(kycV1Path)
      .set("Cookie", superAdmin.cookie)
      .expect(200);

    // Fallback DB ownership check when .meta.json is absent
    await unlink(`${kycDiskPath}.meta.json`);
    await request(app.getHttpServer())
      .get(kycV1Path)
      .set("Cookie", prov1.cookie)
      .expect(403);
    await prisma.verificationRequest.create({
      data: { userId: prov1.user.id, documentUrl: kycUrl },
    });
    await request(app.getHttpServer())
      .get(kycV1Path)
      .set("Cookie", prov1.cookie)
      .expect(200);

    // Cross-compat: file placed directly into storage (simulating Next.js write) is readable by NestJS
    const nextStyleName = `${Date.now()}-deadbeef.png`;
    await writeFile(path.join(tempUploadDir, "services", nextStyleName), VALID_PNG);
    await request(app.getHttpServer())
      .get(`/api/v1/uploads/services/${nextStyleName}`)
      .expect(200);

    // Metadata write failure cleans up orphaned uploaded file
    await expect(
      saveUploadedBuffer({
        buffer: VALID_PDF,
        size: VALID_PDF.length,
        mimetype: "application/pdf",
        folder: "verifications",
        ownerId: prov1.user.id,
        writeMeta: async () => {
          throw new Error("Simulated disk full on meta write");
        },
      })
    ).rejects.toThrow("Simulated disk full on meta write");

    // Rate limit: 30/min allowed, 31st -> 429
    const rlUser = await registerAndLogin("rlup", "CUSTOMER");
    for (let i = 0; i < 30; i++) {
      await request(app.getHttpServer())
        .post("/api/v1/upload")
        .set("Cookie", rlUser.cookie)
        .set("Origin", ORIGIN)
        .field("folder", "services")
        .attach("file", VALID_PNG, {
          filename: `rl-${i}.png`,
          contentType: "image/png",
        })
        .expect(201);
    }
    await request(app.getHttpServer())
      .post("/api/v1/upload")
      .set("Cookie", rlUser.cookie)
      .set("Origin", ORIGIN)
      .field("folder", "services")
      .attach("file", VALID_PNG, {
        filename: "rl-31.png",
        contentType: "image/png",
      })
      .expect(429);
  }, 25_000);
});
