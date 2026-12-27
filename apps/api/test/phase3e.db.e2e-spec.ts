import "reflect-metadata";
import cookieParser from "cookie-parser";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { Prisma, PrismaClient } from "@prisma/client";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { AuthModule } from "../src/auth/auth.module";
import { PRISMA_CLIENT } from "../src/auth/auth.service";
import { RateLimitService } from "../src/auth/rate-limit.service";
import { MessagingService } from "../src/messaging/messaging.service";

const TEST_DB_URL = process.env.AUTH_TEST_DATABASE_URL;
const describeIfDb = TEST_DB_URL ? describe : describe.skip;
const ORIGIN = "http://localhost:3000";

function extractCookie(res: request.Response): string {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const found = list.find((c) => c.startsWith("crescent_session="));
  return found ? found.split(";")[0] : "";
}

describeIfDb("Phase 3E Notifications & Messaging — Real PostgreSQL (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;

  async function cleanPhase3eRows() {
    await prisma.notificationOutbox.deleteMany({
      where: { recipient: { email: { startsWith: "p3e-" } } },
    });
    await prisma.notification.deleteMany({
      where: { user: { email: { startsWith: "p3e-" } } },
    });
    await prisma.message.deleteMany({
      where: {
        OR: [
          { sender: { email: { startsWith: "p3e-" } } },
          { conversation: { customer: { email: { startsWith: "p3e-" } } } },
        ],
      },
    });
    await prisma.conversation.deleteMany({
      where: {
        OR: [
          { customer: { email: { startsWith: "p3e-" } } },
          { provider: { email: { startsWith: "p3e-" } } },
        ],
      },
    });
    await prisma.service.deleteMany({
      where: { provider: { email: { startsWith: "p3e-" } } },
    });
    await prisma.category.deleteMany({
      where: { slug: { startsWith: "p3e-" } },
    });
    await prisma.user.deleteMany({
      where: { email: { startsWith: "p3e-" } },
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
    await cleanPhase3eRows();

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
      await cleanPhase3eRows();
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
    const email = `p3e-${prefix}-${Date.now()}-${Math.random()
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

  it("enforces NotificationsModule auth, latest-30 unreadCount, mark one/all, isolation, and malformed JSON", async () => {
    const u1 = await registerAndLogin("notif1", "CUSTOMER");
    const u2 = await registerAndLogin("notif2", "CUSTOMER");

    await request(app.getHttpServer()).get("/api/v1/notifications").expect(401);
    await request(app.getHttpServer())
      .patch("/api/v1/notifications")
      .set("Origin", ORIGIN)
      .send({})
      .expect(401);

    // Seed 35 unread notifications for u1 and 1 for u2
    const now = Date.now();
    await prisma.notification.createMany({
      data: Array.from({ length: 35 }, (_, i) => ({
        userId: u1.user.id,
        title: `N-${i}`,
        body: `Body-${i}`,
        isRead: false,
        createdAt: new Date(now + i * 1000),
      })),
    });
    const u2Notif = await prisma.notification.create({
      data: {
        userId: u2.user.id,
        title: "U2 Secret",
        body: "Private",
        isRead: false,
      },
    });

    const list1 = await request(app.getHttpServer())
      .get("/api/v1/notifications")
      .set("Cookie", u1.cookie)
      .expect(200);
    expect(list1.body.notifications).toHaveLength(30);
    expect(list1.body.unreadCount).toBe(30);

    // OriginGuard on PATCH
    await request(app.getHttpServer())
      .patch("/api/v1/notifications")
      .set("Cookie", u1.cookie)
      .send({})
      .expect(403);

    // Malformed JSON -> 400 { error: "Invalid JSON request body." }
    const badJson = await request(app.getHttpServer())
      .patch("/api/v1/notifications")
      .set("Cookie", u1.cookie)
      .set("Origin", ORIGIN)
      .set("Content-Type", "application/json")
      .send("{invalid-json")
      .expect(400);
    expect(badJson.body).toEqual({ error: "Invalid JSON request body." });

    // Invalid & empty IDs -> 400
    await request(app.getHttpServer())
      .patch("/api/v1/notifications")
      .set("Cookie", u1.cookie)
      .set("Origin", ORIGIN)
      .send({ id: "" })
      .expect(400);

    await request(app.getHttpServer())
      .patch("/api/v1/notifications")
      .set("Cookie", u1.cookie)
      .set("Origin", ORIGIN)
      .send({ id: 123 })
      .expect(400);

    // Cross-user notification ID does not modify u2's notification
    await request(app.getHttpServer())
      .patch("/api/v1/notifications")
      .set("Cookie", u1.cookie)
      .set("Origin", ORIGIN)
      .send({ id: u2Notif.id })
      .expect(200);
    const reloadedU2 = await prisma.notification.findUniqueOrThrow({
      where: { id: u2Notif.id },
    });
    expect(reloadedU2.isRead).toBe(false);

    // Mark one own notification read
    const firstId = list1.body.notifications[0].id as string;
    const markOne = await request(app.getHttpServer())
      .patch("/api/v1/notifications")
      .set("Cookie", u1.cookie)
      .set("Origin", ORIGIN)
      .send({ id: firstId })
      .expect(200);
    expect(markOne.body).toEqual({ ok: true });

    const listAfterOne = await request(app.getHttpServer())
      .get("/api/v1/notifications")
      .set("Cookie", u1.cookie)
      .expect(200);
    expect(listAfterOne.body.unreadCount).toBe(29);

    // Empty body marks all unread read
    await request(app.getHttpServer())
      .patch("/api/v1/notifications")
      .set("Cookie", u1.cookie)
      .set("Origin", ORIGIN)
      .send()
      .expect(200);

    const listAfterEmpty = await request(app.getHttpServer())
      .get("/api/v1/notifications")
      .set("Cookie", u1.cookie)
      .expect(200);
    expect(listAfterEmpty.body.unreadCount).toBe(0);

    // Mark one unread again, then test `{}` marks all read
    await prisma.notification.update({
      where: { id: firstId },
      data: { isRead: false },
    });
    await request(app.getHttpServer())
      .patch("/api/v1/notifications")
      .set("Cookie", u1.cookie)
      .set("Origin", ORIGIN)
      .send({})
      .expect(200);
    const listAfterObj = await request(app.getHttpServer())
      .get("/api/v1/notifications")
      .set("Cookie", u1.cookie)
      .expect(200);
    expect(listAfterObj.body.unreadCount).toBe(0);
  });

  it("handles MessagingModule validation, ownership, read receipts, outbox, concurrency race, and rate limiting", async () => {
    const cust1 = await registerAndLogin("mcust1", "CUSTOMER");
    const cust2 = await registerAndLogin("mcust2", "CUSTOMER");
    const prov1 = await registerAndLogin("mprov1", "PROVIDER");
    const prov2 = await registerAndLogin("mprov2", "PROVIDER");
    const inactiveProv = await registerAndLogin("minact", "PROVIDER");
    await prisma.user.update({
      where: { id: inactiveProv.user.id },
      data: { isActive: false },
    });

    const cat = await prisma.category.create({
      data: { name: "P3E Cat", slug: `p3e-cat-${Date.now()}` },
    });
    const svc1 = await prisma.service.create({
      data: {
        title: "P3E Svc 1",
        slug: `p3e-svc1-${Date.now()}`,
        description: "Messaging test service 1",
        price: 500,
        categoryId: cat.id,
        providerId: prov1.user.id,
        status: "PUBLISHED",
      },
    });
    const svc2 = await prisma.service.create({
      data: {
        title: "P3E Svc 2",
        slug: `p3e-svc2-${Date.now()}`,
        description: "Messaging test service 2",
        price: 500,
        categoryId: cat.id,
        providerId: prov2.user.id,
        status: "PUBLISHED",
      },
    });

    // Unauthenticated & OriginGuard
    await request(app.getHttpServer()).get("/api/v1/messages").expect(401);
    await request(app.getHttpServer())
      .post("/api/v1/messages")
      .set("Cookie", cust1.cookie)
      .send({ recipientId: prov1.user.id, content: "Hi" })
      .expect(403);

    // Self-messaging -> 400
    const selfRes = await request(app.getHttpServer())
      .post("/api/v1/messages")
      .set("Cookie", cust1.cookie)
      .set("Origin", ORIGIN)
      .send({ recipientId: cust1.user.id, content: "Hi self" })
      .expect(400);
    expect(selfRes.body).toEqual({ error: "You cannot message yourself." });

    // Missing / inactive recipient -> 404
    await request(app.getHttpServer())
      .post("/api/v1/messages")
      .set("Cookie", cust1.cookie)
      .set("Origin", ORIGIN)
      .send({ recipientId: "nonexistent-user-id", content: "Hi" })
      .expect(404);

    await request(app.getHttpServer())
      .post("/api/v1/messages")
      .set("Cookie", cust1.cookie)
      .set("Origin", ORIGIN)
      .send({ recipientId: inactiveProv.user.id, content: "Hi" })
      .expect(404);

    // Customer messaging non-provider -> 400
    const nonProvRes = await request(app.getHttpServer())
      .post("/api/v1/messages")
      .set("Cookie", cust1.cookie)
      .set("Origin", ORIGIN)
      .send({ recipientId: cust2.user.id, content: "Hi customer" })
      .expect(400);
    expect(nonProvRes.body).toEqual({
      error: "Recipient must be a service provider.",
    });

    // Invalid service / wrong provider's service -> 404 / 400
    await request(app.getHttpServer())
      .post("/api/v1/messages")
      .set("Cookie", cust1.cookie)
      .set("Origin", ORIGIN)
      .send({
        recipientId: prov1.user.id,
        serviceId: "nonexistent-service",
        content: "Hi",
      })
      .expect(404);

    await request(app.getHttpServer())
      .post("/api/v1/messages")
      .set("Cookie", cust1.cookie)
      .set("Origin", ORIGIN)
      .send({
        recipientId: prov1.user.id,
        serviceId: svc2.id,
        content: "Wrong service",
      })
      .expect(400);

    // Customer creates conversation with prov1 + svc1 -> 201 + outbox
    const createRes = await request(app.getHttpServer())
      .post("/api/v1/messages")
      .set("Cookie", cust1.cookie)
      .set("Origin", ORIGIN)
      .send({
        recipientId: prov1.user.id,
        serviceId: svc1.id,
        content: "Hello Provider 1!",
      })
      .expect(201);
    const convoId = createRes.body.conversationId as string;
    const msgId = createRes.body.message.id as string;
    expect(convoId).toBeTruthy();

    const outbox = await prisma.notificationOutbox.findUnique({
      where: { idempotencyKey: `message:${msgId}:recipient:${prov1.user.id}` },
    });
    expect(outbox).toBeTruthy();
    expect(outbox!.eventType).toBe("MESSAGE_RECEIVED");

    // Cross-user GET -> 404; unauthorized POST -> 403
    await request(app.getHttpServer())
      .get(`/api/v1/messages?conversationId=${convoId}`)
      .set("Cookie", cust2.cookie)
      .expect(404);

    await request(app.getHttpServer())
      .post("/api/v1/messages")
      .set("Cookie", cust2.cookie)
      .set("Origin", ORIGIN)
      .send({ conversationId: convoId, content: "Intruder" })
      .expect(403);

    // Provider lists conversations (sees 1 unread) then opens thread (marks read)
    const provConvos = await request(app.getHttpServer())
      .get("/api/v1/messages")
      .set("Cookie", prov1.cookie)
      .expect(200);
    expect(provConvos.body.conversations).toHaveLength(1);
    expect(provConvos.body.conversations[0]._count.messages).toBe(1);

    const thread = await request(app.getHttpServer())
      .get(`/api/v1/messages?conversationId=${convoId}`)
      .set("Cookie", prov1.cookie)
      .expect(200);
    expect(thread.body.conversation.messages).toHaveLength(1);

    const provConvosAfterRead = await request(app.getHttpServer())
      .get("/api/v1/messages")
      .set("Cookie", prov1.cookie)
      .expect(200);
    expect(provConvosAfterRead.body.conversations[0]._count.messages).toBe(0);

    // Provider replies -> 201
    await request(app.getHttpServer())
      .post("/api/v1/messages")
      .set("Cookie", prov1.cookie)
      .set("Origin", ORIGIN)
      .send({ conversationId: convoId, content: "Happy to help!" })
      .expect(201);

    // Concurrent first-message creation race resolves to 1 conversation, 2 messages, 0 P2002 failures
    const [raceA, raceB] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/messages")
        .set("Cookie", cust2.cookie)
        .set("Origin", ORIGIN)
        .send({
          recipientId: prov2.user.id,
          serviceId: svc2.id,
          content: "Race message A",
        }),
      request(app.getHttpServer())
        .post("/api/v1/messages")
        .set("Cookie", cust2.cookie)
        .set("Origin", ORIGIN)
        .send({
          recipientId: prov2.user.id,
          serviceId: svc2.id,
          content: "Race message B",
        }),
    ]);
    expect(raceA.status).toBe(201);
    expect(raceB.status).toBe(201);
    expect(raceA.body.conversationId).toBe(raceB.body.conversationId);

    // Rate limit: 30/min allowed, 31st -> 429
    const rlCust = await registerAndLogin("mrl", "CUSTOMER");
    for (let i = 0; i < 30; i++) {
      await request(app.getHttpServer())
        .post("/api/v1/messages")
        .set("Cookie", rlCust.cookie)
        .set("Origin", ORIGIN)
        .send({
          recipientId: prov1.user.id,
          serviceId: svc1.id,
          content: `Msg ${i}`,
        })
        .expect(201);
    }
    const rl429 = await request(app.getHttpServer())
      .post("/api/v1/messages")
      .set("Cookie", rlCust.cookie)
      .set("Origin", ORIGIN)
      .send({
        recipientId: prov1.user.id,
        serviceId: svc1.id,
        content: "Msg 31",
      })
      .expect(429);
    expect(rl429.body).toEqual({
      error: "Too many messages. Please wait a moment before sending again.",
    });
  }, 25_000);

  it("re-throws unrelated Prisma errors rather than swallowing them in conversation race recovery", async () => {
    const fakePrisma = {
      user: {
        findUnique: async () => ({ id: "p1", role: "PROVIDER", isActive: true }),
      },
      conversation: {
        findFirst: async () => null,
        create: async () => {
          throw new Prisma.PrismaClientKnownRequestError(
            "Unrelated constraint",
            {
              code: "P2003",
              clientVersion: "6.19.3",
              meta: { field_name: "providerId" },
            }
          );
        },
      },
    } as unknown as PrismaClient;

    const svc = new MessagingService(fakePrisma, new RateLimitService());
    await expect(
      svc.sendMessage(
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
        { recipientId: "p1", content: "Hello" }
      )
    ).rejects.toThrow("Unrelated constraint");
  });
});
